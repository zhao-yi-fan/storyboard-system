'use strict';

const { ApiController } = require('../lib/api_controller');

class CostController extends ApiController {
  async project() {
    await this.respond(() =>
      this.ctx.service.aiUsage.summary(this.requirePositiveId(this.ctx.params.id)),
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
