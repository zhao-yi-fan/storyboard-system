'use strict';

import { canReadBills } from '../../config/sections/billing';
import { billReport } from '../lib/volc_report';
const { ApiController } = require('../lib/api_controller');

class CostController extends ApiController {
  async project() {
    await this.respond(async () => ({
      ...(await this.ctx.service.aiUsage.summary(this.requirePositiveId(this.ctx.params.id))),
      can_read_bills: canReadBills(Number(this.ctx.state.currentUser.id)),
    }));
  }
  async bills() {
    await this.respond(() =>
      billReport(this.app.mysqlPool, Number(this.ctx.state.currentUser.id), this.ctx.query.period),
    );
  }
  async scene() {
    await this.respond(() =>
      this.ctx.service.aiUsage.summary(undefined, this.requirePositiveId(this.ctx.params.id)),
    );
  }
  async models() {
    await this.respond(() =>
      this.ctx.service.aiUsage.summary(
        undefined,
        undefined,
        this.ctx.query.from,
        this.ctx.query.to,
      ),
    );
  }
  requirePositiveId(value: string) {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('无效 ID');
    return id;
  }
}
module.exports = CostController;
