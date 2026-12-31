import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../dist/config/config.default');
const { readBill, billPeriods } = require('../dist/app/lib/volc_bill');
const { syncBills } = require('../dist/app/lib/volc_sync');
const { buildMysqlConfig } = require('../dist/config/sections/mysql');
const args = process.argv.slice(2);
const preview = args.includes('--preview');
const months = args.filter((x) => x !== '--preview');
if (!months.length) months.push(...billPeriods());
if (months.some((m) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(m))) throw new Error('账期格式 YYYY-MM');
try {
  if (preview) {
    for (const month of months) console.log(month, await readBill(month));
  } else {
    const pool = require('mysql2/promise').createPool(buildMysqlConfig());
    try {
      const result = await syncBills(pool, months);
      console.log(result);
      if (result.busy || result.failed.length) process.exitCode = 1;
    } finally {
      await pool.end();
    }
  }
} catch {
  console.error('账单同步失败，请检查数据库、只读权限和账期');
  process.exitCode = 1;
}
