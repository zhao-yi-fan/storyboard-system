import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { describe, it } from 'mocha';
// @ts-expect-error: egg-bin runs the tests as ESM
const load = createRequire(import.meta.url);
const { readBill, billPeriods } = load('../app/lib/volc_bill');
const { reconcile, billReport } = load('../app/lib/volc_report');
const { syncBills } = load('../app/lib/volc_sync');
const row = {
  Element: 'Doubao-Seedream 4.5-文生图张数',
  BillCategory: '消费-使用',
  PriceUnit: '张',
  Currency: 'CNY',
  ExpenseDate: '2026-07-10',
  Count: '4',
  Price: '0.25',
  DeductionCount: '2',
  PaidAmount: '0.40',
  BillDetailId: 'a',
};
describe('Volcengine reconciliation', () => {
  it('uses Beijing billing periods at year boundaries', () =>
    assert.deepEqual(billPeriods(new Date('2026-12-31T16:00Z')), ['2027-01', '2026-12']));
  it('aggregates all pages without treating discounts as resource deductions', async () => {
    const data = await readBill('2026-07', async (_: string, offset: number) => ({
      Total: 2,
      List: [{ ...row, BillDetailId: String(offset) }],
    }));
    assert.equal(data[0].theoretical, 2);
    assert.equal(data[0].deduction, 1);
    assert.equal(data[0].paid, 0.8);
    assert.equal(reconcile(data, [])[0].difference, null);
    const local = [{ day: row.ExpenseDate, model: data[0].model, estimate: '1.25', attempts: 5 }];
    assert.equal(reconcile(data, local)[0].difference, 0.75);
    assert.equal(reconcile([], local)[0].bill, null);
  });
  it('rejects duplicate IDs, incomplete pages and invalid monetary fields', async () => {
    for (const list of [[row, row], [], [{ ...row, PaidAmount: '' }]])
      await assert.rejects(
        readBill('2026-07', async () => ({ Total: Math.max(1, list.length), List: list })),
      );
  });
  it('does not query storage for an unauthorized caller', async () => {
    await assert.rejects(billReport({}, 0), /无权/);
  });
  it('keeps the snapshot when a page fails and releases the lock', async () => {
    const calls: string[] = [];
    const connection = {
      query: async (sql: string) => {
        calls.push(sql);
        return [[{ acquired: 1 }]];
      },
      execute: async (sql: string) => calls.push(sql),
      release: () => calls.push('released'),
    };
    const result = await syncBills(
      { getConnection: async () => connection },
      ['2026-07'],
      async () => {
        throw new Error('unavailable');
      },
    );
    assert.deepEqual(result.failed, ['2026-07']);
    assert.ok(!calls[1].includes('daily_json'));
    assert.match(calls[2], /RELEASE_LOCK/);
    assert.equal(calls[3], 'released');
  });
});
