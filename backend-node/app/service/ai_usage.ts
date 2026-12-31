'use strict';

const { Service } = require('egg');
import { AI_PRICING, type ModelPrice,resolvePrice } from '../../config/shared/pricing';
import { estimateUsageCost, type ProviderUsage } from '../lib/ai_usage_cost';

type UsageStart = {
  user_id: number;
  project_id?: number;
  scene_id?: number;
  generation_id?: number;
  target_type: string;
  target_id?: number;
  capability: string;
  purpose: string;
  provider: string;
  model: string;
  request_params?: Record<string, unknown>;
  provider_task_id?: string;
};

class AiUsageService extends Service {
  async isolate<T>(action: () => Promise<T>): Promise<T | null> {
    try {
      return await action();
    } catch (error) {
      this.app.logger.error('[ai-usage] %s', (error as Error).message);
      return null;
    }
  }

  estimateCost(model: string, usage: ProviderUsage, resolution?: string) {
    return estimateUsageCost(model, usage, 'succeeded', resolution);
  }

  async start(input: UsageStart): Promise<number | null> {
    return this.isolate(async () => {
      const price = resolvePrice(input.model, String(input.request_params?.resolution ?? ''));
      if (!price) this.app.logger.warn('[ai-usage] unconfigured model: %s', input.model);
      const [result] = await this.app.mysqlPool.execute(
        `INSERT INTO ai_usage_records
        (user_id, project_id, scene_id, generation_id, target_type, target_id, capability,
         purpose, provider, model, request_params_json, billable, unit_price, currency, price_version, provider_task_id,cost_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
        [
          input.user_id,
          input.project_id ?? null,
          input.scene_id ?? null,
          input.generation_id ?? null,
          input.target_type,
          input.target_id ?? null,
          input.capability,
          input.purpose,
          input.provider,
          input.model,
          JSON.stringify(input.request_params ?? {}),
          price?.billable === false ? 0 : 1,
          price ? JSON.stringify(price) : null,
          AI_PRICING.CURRENCY,
          AI_PRICING.VERSION,
          input.provider_task_id ?? null,
          price?.source ?? 'pending',
        ],
      );
      return Number(result.insertId);
    });
  }

  async attachTaskId(id: number | null, taskId: string) {
    if (!id) return;
    await this.isolate(() =>
      this.app.mysqlPool.execute('UPDATE ai_usage_records SET provider_task_id = ? WHERE id = ?', [
        taskId,
        id,
      ]),
    );
  }

  async findTask(provider: string, taskId: string): Promise<number | null> {
    return this.isolate(async () => {
      const [rows] = await this.app.mysqlPool.query(
        'SELECT id FROM ai_usage_records WHERE provider = ? AND provider_task_id = ?',
        [provider, taskId],
      );
      return rows.length ? Number(rows[0].id) : null;
    });
  }

  async finish(id: number | null, status: string, usage: ProviderUsage = {}) {
    if (!id) return;
    await this.isolate(async () => {
      const [rows] = await this.app.mysqlPool.query('SELECT * FROM ai_usage_records WHERE id = ?', [
        id,
      ]);
      if (!rows.length) return;
      const row = rows[0];
      const parse = (value: unknown) => (typeof value === 'string' ? JSON.parse(value) : value);
      const price = parse(row.unit_price) as ModelPrice | undefined;
      const params = parse(row.request_params_json) as Record<string, unknown>;
      const estimate = estimateUsageCost(
        row.model,
        usage,
        status,
        String(params?.resolution ?? ''),
        price ?? { unit: 'image', billable: true, charge_on_failure: false, rate: null },
      );
      // A timeout retry must never overwrite an already finalized result.
      await this.app.mysqlPool.execute(
        `UPDATE ai_usage_records SET status = ?, usage_unit = ?, quantity = ?, input_tokens = ?,
        output_tokens = ?, cached_input_tokens = ?, raw_usage_json = ?, estimated_cost = ?
        WHERE id = ? AND status NOT IN ('succeeded', 'failed')`,
        [
          status,
          estimate.usage_unit,
          usage.quantity ?? null,
          usage.input_tokens ?? null,
          usage.output_tokens ?? null,
          usage.cached_input_tokens ?? null,
          JSON.stringify(usage.raw_usage ?? null),
          estimate.estimated_cost,
          id,
        ],
      );
    });
  }

  async track<T>(
    input: UsageStart,
    invoke: (hooks: {
      onUsage: (usage: ProviderUsage) => void;
      onTaskCreated: (taskId: string) => Promise<void>;
    }) => Promise<T>,
    taskId?: string,
  ): Promise<T> {
    const id = taskId ? await this.findTask(input.provider, taskId) : await this.start(input);
    let usage: ProviderUsage = {};
    try {
      const result = await invoke({
        onUsage: (value) => {
          usage = value;
        },
        onTaskCreated: async (value) => {
          await this.attachTaskId(id, value);
        },
      });
      if (input.capability === 'voice') usage.quantity = 1;
      if (input.capability === 'image') usage.quantity ??= 1;
      if (input.provider === 'local')
        usage.quantity ??= Number(input.request_params?.duration ?? 0);
      await this.finish(id, 'succeeded', usage);
      return result;
    } catch (error) {
      const status = (error as { code?: string }).code === 'VIDEO_TIMEOUT' ? 'timeout' : 'failed';
      await this.finish(id, status, usage);
      throw error;
    }
  }

  async summary(projectId?: number, sceneId?: number, from?: string, to?: string) {
    const userId = Number(this.ctx.state.currentUser.id);
    if (projectId || sceneId) {
      const [owners] = sceneId
        ? await this.app.mysqlPool.query(
            'SELECT p.id FROM scenes s JOIN projects p ON p.id=s.project_id WHERE s.id=? AND p.user_id=? AND s.deleted_at IS NULL AND p.deleted_at IS NULL',
            [sceneId, userId],
          )
        : await this.app.mysqlPool.query(
            'SELECT id FROM projects WHERE id=? AND user_id=? AND deleted_at IS NULL',
            [projectId, userId],
          );
      if (!owners.length) throw new Error('无权访问该项目');
      projectId = Number(owners[0].id);
    }
    const clauses = ['u.user_id = ?'];
    const params: unknown[] = [userId];
    if (projectId) {
      clauses.push('u.project_id = ?');
      params.push(projectId);
    }
    if (sceneId) {
      clauses.push('u.scene_id = ?');
      params.push(sceneId);
    }
    for (const [value, operator] of [
      [from, '>='],
      [to, '<'],
    ] as const) {
      if (value) {
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          !Number.isFinite(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== value
        )
          throw new Error('日期格式应为 YYYY-MM-DD');
        clauses.push(`u.created_at ${operator} ?`);
        params.push(value);
      }
    }
    const where = clauses.join(' AND ');
    const metrics = `COUNT(*) AS attempts, SUM(u.status='succeeded') AS succeeded,
      SUM(u.status='failed') AS failed, SUM(u.estimated_cost IS NULL) AS unpriced_count,
      SUM(u.estimated_cost) AS estimated_cost`;
    const [totals] = await this.app.mysqlPool.query(
      `SELECT ${metrics} FROM ai_usage_records u WHERE ${where}`,
      params,
    );
    const [capabilities] = await this.app.mysqlPool.query(
      `SELECT u.capability, ${metrics} FROM ai_usage_records u WHERE ${where} GROUP BY u.capability`,
      params,
    );
    const [models] = await this.app.mysqlPool.query(
      `SELECT u.provider, u.model, ${metrics} FROM ai_usage_records u WHERE ${where} GROUP BY u.provider,u.model`,
      params,
    );
    const [topScenes] = await this.app.mysqlPool.query(
      `SELECT u.scene_id, s.title, ${metrics} FROM ai_usage_records u LEFT JOIN scenes s ON s.id=u.scene_id WHERE ${where} AND u.scene_id IS NOT NULL GROUP BY u.scene_id,s.title ORDER BY SUM(u.estimated_cost) DESC LIMIT 10`,
      params,
    );
    const [records] = sceneId
      ? await this.app.mysqlPool.query(
          `SELECT id, capability, purpose, provider, model, status, usage_unit, quantity, input_tokens, output_tokens, cached_input_tokens, estimated_cost, currency, price_version, created_at FROM ai_usage_records u WHERE ${where} ORDER BY id DESC LIMIT 100`,
          params,
        )
      : [[]];
    let adopted = 0;
    if (projectId) {
      const [rows] = await this.app.mysqlPool.query(
        `SELECT COUNT(DISTINCT s.id) AS count FROM scenes s JOIN scene_media_generations g ON g.scene_id=s.id WHERE s.project_id=? AND s.deleted_at IS NULL AND g.deleted_at IS NULL AND g.media_type='video' AND g.status='succeeded' AND g.is_current=1`,
        [projectId],
      );
      adopted = Number(rows[0].count);
    }
    const normalize = (row: Record<string, unknown>) => ({
      ...row,
      attempts: Number(row.attempts ?? 0),
      succeeded: Number(row.succeeded ?? 0),
      failed: Number(row.failed ?? 0),
      unpriced_count: Number(row.unpriced_count ?? 0),
      estimated_cost:
        row.estimated_cost === null || row.estimated_cost === undefined
          ? null
          : Number(row.estimated_cost),
    });
    const video = capabilities.find((row: Record<string, unknown>) => row.capability === 'video');
    return {
      ...normalize(totals[0]),
      currency: AI_PRICING.CURRENCY,
      records,
      by_capability: capabilities.map(normalize),
      by_model: models.map(normalize),
      top_scenes: topScenes.map(normalize),
      adopted_scenes: adopted,
      cost_per_adopted_scene:
        adopted &&
        video &&
        video.estimated_cost !== null &&
        video.estimated_cost !== undefined &&
        !Number(video.unpriced_count)
          ? Number(video.estimated_cost) / adopted
          : null,
    };
  }

  async recordImmediate(input: UsageStart, status: string, usage: ProviderUsage) {
    const id = await this.start(input);
    await this.finish(id, status, usage);
    return id;
  }
}

module.exports = AiUsageService;
