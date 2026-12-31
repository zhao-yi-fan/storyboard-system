import type { Pool, RowDataPacket } from 'mysql2/promise';

import { billPeriods, readBill } from './volc_bill';

export async function syncBills(pool: Pool, periods = billPeriods(), load = readBill) {
  const conn = await pool.getConnection();
  const failed: string[] = [];
  try {
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT GET_LOCK('storyboard.volc.bills',0) AS acquired",
    );
    if (rows[0].acquired !== 1) return { busy: true, failed };
    try {
      for (const period of periods) {
        try {
          const data = await load(period);
          await conn.execute(
            `INSERT INTO volc_bill_months(period,daily_json,synced_at) VALUES(?,?,UTC_TIMESTAMP())
 ON DUPLICATE KEY UPDATE daily_json=VALUES(daily_json), synced_at=UTC_TIMESTAMP(), failed_at=NULL`,
            [period, JSON.stringify(data)],
          );
        } catch {
          failed.push(period);
          await conn.execute(
            `INSERT INTO volc_bill_months(period,failed_at) VALUES(?,UTC_TIMESTAMP())
 ON DUPLICATE KEY UPDATE failed_at=UTC_TIMESTAMP()`,
            [period],
          );
        }
      }
    } finally {
      await conn.query("SELECT RELEASE_LOCK('storyboard.volc.bills')");
    }
    return { busy: false, failed };
  } finally {
    conn.release();
  }
}
