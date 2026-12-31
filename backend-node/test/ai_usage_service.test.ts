import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { describe, it } from 'mocha';

// @ts-expect-error: tests execute as ESM while tsc assumes CJS
const cjsRequire = createRequire(import.meta.url);
const AiUsage = cjsRequire('../app/service/ai_usage');

describe('AI usage service isolation', () => {
  it('does not propagate a broken database to generation callers', async () => {
    const errors: unknown[] = [];
    const service = Object.create(AiUsage.prototype);
    service.app = {
      logger: { error: (...args: unknown[]) => errors.push(args), warn() {} },
      mysqlPool: {
        execute: async () => {
          throw new Error('offline');
        },
        query: async () => {
          throw new Error('offline');
        },
      },
    };
    const id = await service.start({
      user_id: 1,
      model: 'unknown',
      provider: 'ark',
      capability: 'video',
      purpose: 'video',
      target_type: 'scene',
    });
    assert.equal(id, null);
    await service.attachTaskId(1, 'task');
    await service.finish(1, 'succeeded', {});
    assert.equal(errors.length, 3);
  });
  it('finds the same provider task on resume and uses the original price snapshot', async () => {
    const writes: Array<{ sql: string; params: unknown[] }> = [];
    const service = Object.create(AiUsage.prototype);
    service.app = {
      logger: { error() {}, warn() {} },
      mysqlPool: {
        query: async (sql: string) => [
          sql.includes('WHERE provider')
            ? [{ id: 9 }]
            : [
                {
                  id: 9,
                  model: 'retired',
                  unit_price: JSON.stringify({
                    unit: 'video_second',
                    rate: 2,
                    billable: true,
                    charge_on_failure: false,
                  }),
                  request_params_json: '{}',
                },
              ],
        ],
        execute: async (sql: string, params: unknown[]) => {
          writes.push({ sql, params });
          return [{}];
        },
      },
    };
    assert.equal(await service.findTask('ark', 'task'), 9);
    await service.finish(9, 'succeeded', { quantity: 5 });
    assert.equal(writes[0].params[7], 10);
    assert.match(writes[0].sql, /status NOT IN/);
  });
});

describe('AI cost access and statistics', () => {
  it('rejects another owner before reading any cost records', async () => {
    const service = Object.create(AiUsage.prototype);
    const calls: string[] = [];
    service.ctx = { state: { currentUser: { id: 2 } } };
    service.app = {
      mysqlPool: {
        query: async (sql: string) => {
          calls.push(sql);
          return [[]];
        },
      },
    };
    await assert.rejects(() => service.summary(10), /无权访问/);
    await assert.rejects(() => service.summary(undefined, 20), /无权访问/);
    assert.equal(calls.length, 2);
    assert.ok(calls.every((sql) => !sql.includes('ai_usage_records')));
  });
  it('preserves unknown amounts and computes per adopted scene from video costs', async () => {
    const service = Object.create(AiUsage.prototype);
    service.ctx = { state: { currentUser: { id: 1 } } };
    service.app = {
      mysqlPool: {
        query: async (sql: string, params: unknown[]) => {
          assert.ok(params.includes(1) || sql.includes('COUNT(DISTINCT'));
          if (sql.includes('SELECT id FROM projects')) return [[{ id: 10 }]];
          if (sql.includes('COUNT(DISTINCT')) return [[{ count: 2 }]];
          if (sql.includes('GROUP BY u.capability'))
            return [
              [{ capability: 'video', attempts: 3, estimated_cost: '12', unpriced_count: 0 }],
            ];
          if (sql.includes('GROUP BY')) return [[]];
          return [
            [{ attempts: 4, succeeded: 3, failed: 1, estimated_cost: '12', unpriced_count: 1 }],
          ];
        },
      },
    };
    const result = await service.summary(10);
    assert.equal(result.attempts, 4);
    assert.equal(result.unpriced_count, 1);
    assert.equal(result.cost_per_adopted_scene, 6);
    assert.equal(result.estimated_cost, 12);
    await assert.rejects(() => service.summary(undefined, undefined, 'invalid'), /日期/);
  });
  it('starts one observation, records timeout, and reuses it on resume', async () => {
    const service = Object.create(AiUsage.prototype);
    let starts = 0;
    const finishes: unknown[] = [];
    service.start = async () => {
      starts++;
      return 12;
    };
    service.findTask = async () => 12;
    service.attachTaskId = async () => undefined;
    service.finish = async (...args: unknown[]) => {
      finishes.push(args);
    };
    const input = { provider: 'ark', model: 'test', capability: 'video' };
    await assert.rejects(
      () =>
        service.track(input, async (hooks: any) => {
          await hooks.onTaskCreated('task');
          throw Object.assign(new Error('timeout'), { code: 'VIDEO_TIMEOUT' });
        }),
      /timeout/,
    );
    const value = await service.track(
      input,
      async (hooks: any) => {
        hooks.onUsage({ quantity: 100 });
        return 'url';
      },
      'task',
    );
    assert.equal(value, 'url');
    assert.equal(starts, 1);
    assert.deepEqual(finishes, [
      [12, 'timeout', {}],
      [12, 'succeeded', { quantity: 100 }],
    ]);
  });
});

const { trackUsage } = cjsRequire('../app/lib/ai_usage_tracking');
describe('usage attribution', () => {
  it('keeps capability, purpose, and project owner across every generating target', async () => {
    const tracked: Array<Record<string, unknown>> = [];
    const ctx = {
      state: { currentUser: { id: 2 } },
      app: {
        mysqlPool: { query: async () => [[{ project_id: 10, scene_id: 20, user_id: 2 }]] },
        logger: { error() {} },
      },
      service: {
        aiUsage: {
          track: async (
            input: Record<string, unknown>,
            run: (hooks: object) => Promise<unknown>,
          ) => {
            tracked.push(input);
            return run({});
          },
        },
      },
    };
    const cases = [
      ['scene', 'scene_video', 'video'],
      ['storyboard', 'storyboard_video', 'video'],
      ['scene', 'scene_cover', 'image'],
      ['storyboard', 'storyboard_cover', 'image'],
      ['character', 'character', 'image'],
      ['character', 'voice', 'voice'],
      ['asset', 'asset', 'image'],
      ['project', 'script_import', 'llm'],
      ['scene', 'prompt_optimization', 'llm'],
      ['user', 'description_optimization', 'llm'],
      ['scene', 'shot_direction', 'llm'],
    ];
    for (const [target_type, purpose, capability] of cases) {
      assert.equal(
        await trackUsage(
          ctx,
          { target_type, purpose, capability, target_id: 20 },
          async () => 'result',
        ),
        'result',
      );
    }
    assert.equal(tracked.length, cases.length);
    assert.ok(tracked.every((row) => row.user_id === 2));
    assert.deepEqual(
      tracked.map((row) => row.purpose),
      cases.map((row) => row[1]),
    );
    assert.ok(
      tracked.filter((row) => row.target_type !== 'user').every((row) => row.project_id === 10),
    );
  });
  it('records image and video separately and passes the original task identity on resume', async () => {
    const service = Object.create(AiUsage.prototype);
    const records: Array<Record<string, unknown>> = [];
    const finishes: unknown[] = [];
    service.start = async (input: Record<string, unknown>) => {
      records.push(input);
      return records.length;
    };
    service.finish = async (...args: unknown[]) => {
      finishes.push(args);
    };
    service.findTask = async () => 2;
    service.attachTaskId = async () => undefined;
    const input = { provider: 'ark', target_type: 'scene', target_id: 20, purpose: 'cover' };
    await service.track({ ...input, capability: 'image' }, async () => 'image');
    await service.track({ ...input, capability: 'video' }, async (hooks: any) => {
      await hooks.onTaskCreated('cloud-id');
      return 'video';
    });
    await service.track({ ...input, capability: 'video' }, async () => 'video', 'cloud-id');
    assert.equal(records.length, 2);
    assert.deepEqual(
      records.map((row) => row.capability),
      ['image', 'video'],
    );
    assert.equal(finishes.length, 3);
  });
});

describe('generation cost preview', () => {
  it('exposes zero for local video and NULL for pending or unknown models', () => {
    const service = Object.create(AiUsage.prototype);
    assert.equal(
      service.estimateCost('minimax-h3-local', { quantity: 5 }, 'preview').estimated_cost,
      0,
    );
    assert.equal(
      service.estimateCost('minimax-h3-local', { quantity: 15 }, '768p').estimated_cost,
      0,
    );
    assert.equal(service.estimateCost('unknown', { quantity: 5 }, '720p').estimated_cost, null);
    const { previewUsageCost } = cjsRequire('../app/lib/ai_usage_cost');
    assert.equal(previewUsageCost('unknown', 5).cost_status, 'price_pending');
    assert.equal(previewUsageCost('minimax-h3-local', 5).estimated_cost, 0);
  });
});

describe('voice price snapshots', () => {
  it('records the public call price and counts one creation regardless of preview duration', async () => {
    const service = Object.create(AiUsage.prototype);
    let params: unknown[] = [];
    service.app = {
      mysqlPool: {
        execute: async (_sql: string, values: unknown[]) => {
          params = values;
          return [{ insertId: 3 }];
        },
      },
    };
    let quantity = 0;
    service.finish = async (_id: number, _status: string, usage: { quantity: number }) => {
      quantity = usage.quantity;
    };
    await service.track(
      { model: 'qwen-voice-design', capability: 'voice' },
      async ({ onUsage }: { onUsage: (value: unknown) => void }) => onUsage({ quantity: 5 }),
    );
    assert.equal(params[16], 'official');
    assert.equal(JSON.parse(String(params[12])).rate, 0.01);
    assert.equal(quantity, 1);
  });
});
