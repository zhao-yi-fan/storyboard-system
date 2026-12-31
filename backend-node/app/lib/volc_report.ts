import type { Pool, RowDataPacket } from 'mysql2/promise';

import { canReadBills } from '../../config/sections/billing';
import { DEFAULT_PROVIDER_MODEL as models } from '../../config/shared/constants';
import { billPeriods, type DailyBill } from './volc_bill';

type Usage = { day: string; model: string; estimate: string | null; attempts: number };
export function reconcile(bills: DailyBill[], usage: Usage[]) {
  const rows = new Map<
    string,
    {
      day: string;
      model: string;
      bill: DailyBill | null;
      estimate: number | null;
      attempts: number;
    }
  >();
  for (const bill of bills)
    rows.set(bill.day + bill.model, {
      day: bill.day,
      model: bill.model,
      bill,
      estimate: null,
      attempts: 0,
    });
  for (const item of usage) {
    const key = item.day + item.model;
    rows.set(key, {
      day: item.day,
      model: item.model,
      bill: rows.get(key)?.bill ?? null,
      estimate: item.estimate === null ? null : Number(item.estimate),
      attempts: Number(item.attempts),
    });
  }
  return [...rows.values()]
    .sort((a, b) => b.day.localeCompare(a.day) || a.model.localeCompare(b.model))
    .map((row) => ({
      ...row,
      difference:
        row.bill && row.estimate !== null
          ? Number((row.bill.theoretical - row.estimate).toFixed(6))
          : null,
    }));
}
export async function billReport(pool: Pool, userId: number, period = billPeriods()[0]) {
  if (!canReadBills(userId)) throw new Error('无权查看账户账单');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('无效账期');
  const [snapshots] = await pool.query<RowDataPacket[]>(
    'SELECT period,daily_json,synced_at,failed_at FROM volc_bill_months WHERE period=?',
    [period],
  );
  const snapshot = snapshots[0];
  const raw = snapshot?.daily_json;
  const bills: DailyBill[] = typeof raw === 'string' ? JSON.parse(raw) : (raw ?? []);
  const start = period + '-01';
  const [usage] = await pool.query<(RowDataPacket & Usage)[]>(
    `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL (28800-TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),NOW())) SECOND),'%Y-%m-%d') AS day,model,
 COUNT(*) AS attempts,IF(COUNT(estimated_cost)=COUNT(*),SUM(estimated_cost),NULL) AS estimate
 FROM ai_usage_records WHERE provider='ark' AND status='succeeded' AND model IN (?,?)
 AND created_at >= DATE_ADD(?, INTERVAL (TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),NOW())-28800) SECOND)
 AND created_at < DATE_ADD(DATE_ADD(?,INTERVAL 1 MONTH), INTERVAL (TIMESTAMPDIFF(SECOND,UTC_TIMESTAMP(),NOW())-28800) SECOND)
 GROUP BY day,model`,
    [models.SEEDANCE, models.SEEDREAM_IMAGE, start, start],
  );
  return {
    period,
    synced_at: snapshot?.synced_at ?? null,
    failed: !!snapshot?.failed_at,
    rows: reconcile(bills, usage),
  };
}
