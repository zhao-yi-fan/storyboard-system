import { setTimeout as wait } from 'node:timers/promises';

import Service from '@volcengine/openapi/lib/base/service';
import Decimal from 'decimal.js';

import { billingCredentials } from '../../config/sections/billing';
import { DEFAULT_PROVIDER_MODEL as models } from '../../config/shared/constants';

type Detail = Record<string, string>;
type Page = { Total: number; List: Detail[] };
export type DailyBill = {
  day: string;
  model: string;
  theoretical: number;
  deduction: number;
  paid: number;
  quantity: number;
  deducted_quantity: number;
};
export function billPeriods(now = new Date()) {
  const beijing = new Date(now.getTime() + 28800000);
  beijing.setUTCDate(1);
  const current = beijing.toISOString().slice(0, 7);
  beijing.setUTCMonth(beijing.getUTCMonth() - 1);
  return [current, beijing.toISOString().slice(0, 7)];
}
function number(value: string) {
  if (typeof value !== 'string' || !/^\d+(\.\d+)?$/.test(value))
    throw new Error('账单数值缺失或异常');
  return new Decimal(value);
}
function add(rows: Map<string, DailyBill>, r: Detail, period: string) {
  const image = /^Doubao-Seedream 4\.5-(文生图|图像编辑)张数$/.test(r.Element);
  const video = /^Doubao-Seedance-2\.0在线推理(1080P)?（无输入视频）$/.test(r.Element);
  if (!image && !video) return;
  if (r.BillCategory !== '消费-使用') return;
  const day = r.ExpenseDate;
  if (
    r.Currency !== 'CNY' ||
    r.PriceUnit !== (image ? '张' : '千tokens') ||
    !day?.startsWith(period + '-') ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    throw new Error('账单单位或日期不匹配');
  const model = image ? models.SEEDREAM_IMAGE : models.SEEDANCE;
  const key = day + model;
  const row = rows.get(key) ?? {
    day,
    model,
    theoretical: 0,
    deduction: 0,
    paid: 0,
    quantity: 0,
    deducted_quantity: 0,
  };
  const price = number(r.Price),
    count = number(r.Count),
    deducted = number(r.DeductionCount);
  if (deducted.gt(count)) throw new Error('抵扣用量超过总用量');
  const scale = image ? 1 : 1000;
  row.quantity = new Decimal(row.quantity).plus(count.times(scale)).toNumber();
  row.deducted_quantity = new Decimal(row.deducted_quantity).plus(deducted.times(scale)).toNumber();
  row.theoretical = new Decimal(row.theoretical).plus(price.times(count)).toNumber();
  row.deduction = new Decimal(row.deduction).plus(price.times(deducted)).toNumber();
  row.paid = new Decimal(row.paid).plus(number(r.PaidAmount)).toNumber();
  rows.set(key, row);
}
async function fetchPage(period: string, offset: number) {
  const api = new Service({
    ...billingCredentials(),
    protocol: 'https:',
    host: 'billing.volcengineapi.com',
    serviceName: 'billing',
  });
  const list = api.createAPI<Record<string, string>, Page>('ListBillDetail', {
    method: 'GET',
    Version: '2022-01-01',
  });
  const response = await list({
    GroupTerm: '0',
    GroupPeriod: '2',
    BillPeriod: period,
    Limit: '300',
    Offset: String(offset),
    NeedRecordNum: '1',
  });
  if (!response.Result || response.ResponseMetadata?.Error) throw new Error('火山账单请求失败');
  return response.Result;
}
export async function readBill(period: string, fetcher = fetchPage) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('无效账期');
  const rows = new Map<string, DailyBill>(),
    seen = new Set<string>();
  let total: number | undefined;
  do {
    if (seen.size) await wait(250);
    const page = await fetcher(period, seen.size);
    total ??= page.Total;
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      total !== page.Total ||
      !Array.isArray(page.List) ||
      (!page.List.length && total > 0)
    )
      throw new Error('账单分页不完整');
    for (const r of page.List) {
      if (!r.BillDetailId || seen.has(r.BillDetailId)) throw new Error('账单明细重复或缺少 ID');
      seen.add(r.BillDetailId);
      add(rows, r, period);
    }
  } while (seen.size < total);
  if (seen.size !== total) throw new Error('账单总数不一致');
  return [...rows.values()].sort(
    (a, b) => b.day.localeCompare(a.day) || a.model.localeCompare(b.model),
  );
}
