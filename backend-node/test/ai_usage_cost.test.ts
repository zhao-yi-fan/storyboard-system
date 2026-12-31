import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { describe, it } from 'mocha';

// @ts-expect-error: tests execute as ESM while tsc assumes CJS
const cjsRequire = createRequire(import.meta.url);
const { estimateUsageCost } = cjsRequire('../app/lib/ai_usage_cost');
const { AI_PRICING } = cjsRequire('../config/shared/pricing');

describe('account pricing', () => {
  it('distinguishes pending prices, unknown models, free calls and failures', () => {
    assert.equal(estimateUsageCost('unknown', { quantity: 1 }, 'succeeded').estimated_cost, null);
    assert.equal(
      estimateUsageCost('minimax-h3-local', { quantity: 15 }, 'succeeded').estimated_cost,
      0,
    );
    const model =
      Object.keys(AI_PRICING.MODELS).find((key) => AI_PRICING.MODELS[key].billable) || '';
    assert.equal(estimateUsageCost(model, { quantity: 10 }, 'succeeded').estimated_cost, null);
    assert.equal(estimateUsageCost(model, {}, 'failed').estimated_cost, 0);
    assert.ok(Object.isFrozen(AI_PRICING.MODELS[model]));
  });
  it('prices cached tokens once and supports resolution rates', () => {
    const price = {
      unit: 'token',
      billable: true,
      charge_on_failure: false,
      rate: null,
      input_rate: 0.01,
      cached_input_rate: 0.001,
      output_rate: 0.02,
    };
    assert.equal(
      estimateUsageCost(
        'test',
        { input_tokens: 100, cached_input_tokens: 20, output_tokens: 10 },
        'succeeded',
        undefined,
        price,
      ).estimated_cost,
      1.02,
    );
    assert.equal(estimateUsageCost('test', {}, 'succeeded', undefined, price).estimated_cost, null);
    const video = {
      unit: 'video_second',
      billable: true,
      charge_on_failure: false,
      rate: null,
      resolutions: { '720p': 0.5, '1080p': 1 },
    };
    assert.equal(
      estimateUsageCost('test', { quantity: 10 }, 'succeeded', '720p', video).estimated_cost,
      5,
    );
    assert.equal(
      estimateUsageCost('test', { quantity: 10 }, 'succeeded', '1080p', video).estimated_cost,
      10,
    );
  });
});

describe('model identity for pricing', () => {
  it('resolves the UI alias to the configured provider model and keeps text/video variants separate', () => {
    const { resolveUsageModel } = cjsRequire('../app/lib/ai_usage_cost');
    assert.equal(
      resolveUsageModel({ seedanceModel: 'account-seedance' }, 'seedance-2.0', 'ark'),
      'account-seedance',
    );
    assert.equal(
      resolveUsageModel({ wanxTextVideoModel: 'account-t2v' }, 'wan2.7-i2v', 'dashscope', false),
      'account-t2v',
    );
    assert.equal(resolveUsageModel({}, 'wan2.7-i2v', 'dashscope', true), 'wan2.7-i2v');
  });
});

describe('official pricing and account overrides', () => {
  const { resolvePrice } = cjsRequire('../config/shared/pricing');
  const { previewUsageCost } = cjsRequire('../app/lib/ai_usage_cost');
  const { DEFAULT_PROVIDER_MODEL: m } = cjsRequire('../config/shared/constants');
  it('resolves the actual tier and keeps unverified prices unknown', () => {
    for (const model of [m.WANX_VIDEO, m.WANX_TEXT_VIDEO]) {
      assert.equal(previewUsageCost(model, 5, '720P').estimated_cost, 3);
      assert.equal(previewUsageCost(model, 5, '1080p').estimated_cost, 5);
      assert.equal(previewUsageCost(model, 5, '480p').estimated_cost, null);
    }
    assert.equal(previewUsageCost(m.SEEDANCE, 5, '720p').cost_status, 'usage_pending');
    assert.equal(
      estimateUsageCost(m.SEEDANCE, { quantity: 100000 }, 'succeeded', '1080P').estimated_cost,
      5.1,
    );
    assert.equal(previewUsageCost(m.SEEDREAM_IMAGE, 1).estimated_cost, null);
    assert.equal(previewUsageCost(m.DASHSCOPE_VOICE_DESIGN, 1).estimated_cost, 0.01);
  });
  it('honors zero, ignores invalid rates and preserves unaffected tiers', () => {
    const custom = {
      [m.WANX_VIDEO]: { resolutions: { '720p': 0, '1080p': -1 } },
      [m.SEEDREAM_IMAGE]: { rate: 0.2 },
    };
    assert.equal(resolvePrice(m.WANX_VIDEO, '720p', undefined, custom).rate, 0);
    assert.equal(resolvePrice(m.WANX_VIDEO, '1080p', undefined, custom).rate, 1);
    assert.equal(resolvePrice(m.SEEDREAM_IMAGE, '', undefined, custom).rate, 0.2);
  });
  it('locks Beijing time rates, including breaks, weekends and holidays', () => {
    const price = (date: string) => resolvePrice(m.DEEPSEEK, '', new Date(date + '+08:00'));
    const peak = price('2026-12-10T09:00');
    assert.equal(peak.input_rate, 2e-6);
    for (const t of [
      '2026-12-10T12:00',
      '2026-12-10T18:00',
      '2026-12-12T10:00',
      '2027-02-05T10:00',
    ])
      assert.equal(price(t).input_rate, 1e-6);
    assert.equal(
      estimateUsageCost(
        m.DEEPSEEK,
        { input_tokens: 2000000, cached_input_tokens: 1000000, output_tokens: 1000000 },
        'succeeded',
        '',
        peak,
      ).estimated_cost,
      10.04,
    );
    const mixed = resolvePrice(m.DEEPSEEK, '', new Date('2026-12-10T14:00+08:00'), {
      [m.DEEPSEEK]: { input_rate: 0 },
    });
    assert.equal(mixed.source, 'mixed');
    assert.equal(mixed.output_rate, 8e-6);
    assert.equal(mixed.input_rate, 0);
  });
});
