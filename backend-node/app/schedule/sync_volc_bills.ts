import type { Pool } from 'mysql2/promise';

import { billingEnabled } from '../../config/sections/billing';
import { syncBills } from '../lib/volc_sync';
export = {
  schedule: { cron: '0 15 * * * *', type: 'worker' },
  async task(ctx: { app: { mysqlPool: Pool; logger: { error: (msg: string) => void } } }) {
    if (!billingEnabled()) return;
    try {
      const { failed } = await syncBills(ctx.app.mysqlPool);
      if (failed.length)
        ctx.app.logger.error('[billing] 同步失败，下次自动重试 ' + failed.join(','));
    } catch {
      ctx.app.logger.error('[billing] 无法写入账单快照');
    }
  },
};
