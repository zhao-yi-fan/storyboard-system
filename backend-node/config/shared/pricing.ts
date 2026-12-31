'use strict';

import { DEFAULT_LOCAL_WORKER, DEFAULT_PROVIDER_MODEL } from './constants';

export type ModelPrice = Readonly<{
  source?: string;
  unit: 'video_token' | 'video_second' | 'image' | 'voice_call' | 'token';
  billable: boolean;
  charge_on_failure: boolean;
  rate: number | null;
  input_rate?: number | null;
  cached_input_rate?: number | null;
  output_rate?: number | null;
  resolutions?: Readonly<Record<string, number | null>>;
}>;

const pending = (unit: ModelPrice['unit']): ModelPrice =>
  Object.freeze({
    unit,
    billable: true,
    charge_on_failure: false,
    rate: null,
  });

// https://help.aliyun.com/zh/model-studio/model-pricing
const wanPrice = Object.freeze({
  ...pending('video_second'),
  resolutions: Object.freeze({ '720p': 0.6, '1080p': 1 }),
});
// https://docs.volcengine.com/docs/ark/model-pricing?lang=zh
// Seedance requests currently contain no video input. Seedream 4.5 uses the account bill rate.
// Rates are CNY per individual unit. NULL means the account price is not configured.
export const AI_PRICING = Object.freeze({
  VERSION: '2026-12-billing-v2',
  CURRENCY: 'CNY',
  MODELS: Object.freeze<Record<string, ModelPrice>>({
    [DEFAULT_PROVIDER_MODEL.SEEDANCE]: Object.freeze({
      ...pending('video_token'),
      resolutions: Object.freeze({ '480p': 46e-6, '720p': 46e-6, '1080p': 51e-6 }),
    }),
    [DEFAULT_PROVIDER_MODEL.WANX_VIDEO]: wanPrice,
    [DEFAULT_PROVIDER_MODEL.WANX_TEXT_VIDEO]: wanPrice,
    [DEFAULT_PROVIDER_MODEL.SEEDREAM_IMAGE]: pending('image'),
    [DEFAULT_PROVIDER_MODEL.DASHSCOPE_VOICE_DESIGN]: Object.freeze({
      ...pending('voice_call'),
      rate: 0.01,
    }),
    [DEFAULT_PROVIDER_MODEL.DASHSCOPE_VOICE_TARGET]: pending('voice_call'),
    [DEFAULT_PROVIDER_MODEL.DEEPSEEK]: Object.freeze({
      ...pending('token'),
      input_rate: null,
      cached_input_rate: null,
      output_rate: null,
    }),
    [DEFAULT_LOCAL_WORKER.MODEL]: Object.freeze({
      unit: 'video_second',
      billable: false,
      charge_on_failure: false,
      rate: 0,
    }),
  }),
});

// Shared provider account, CNY per single unit. Bump VERSION on edits.
// A model-wide rate covers all resolutions unless a more specific rate is present.
type Override = Partial<
  Pick<ModelPrice, 'rate' | 'resolutions' | 'input_rate' | 'cached_input_rate' | 'output_rate'>
>;
type Overrides = Readonly<Record<string, Override>>;
export const ACCOUNT_PRICES: Overrides = Object.freeze({
  [DEFAULT_PROVIDER_MODEL.SEEDREAM_IMAGE]: Object.freeze({ rate: 0.25 }),
  // [DEFAULT_PROVIDER_MODEL.WANX_VIDEO]: { resolutions: { '720p': 0.45 } },
  // [DEFAULT_PROVIDER_MODEL.DEEPSEEK]: { input_rate: 0.8e-6 },
});

// State Council holiday schedules, inclusive MMDD ranges.
const holidays: Record<number, number[][]> = {
  2026: [
    [101, 103],
    [215, 223],
    [404, 406],
    [501, 505],
    [619, 621],
    [925, 927],
    [1001, 1007],
  ],
  2027: [
    [101, 103],
    [205, 213],
    [403, 405],
    [501, 505],
    [609, 609],
    [915, 915],
    [1001, 1007],
  ],
};

// https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
function flashPrices(now: Date): Override {
  const time = new Date(now.getTime() + 8 * 3600000);
  const hour = time.getUTCHours();
  const weekday = time.getUTCDay();
  const workHours =
    weekday >= 1 && weekday <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18));
  const calendar = holidays[time.getUTCFullYear()];
  if (workHours && !calendar) return {};
  const day = (time.getUTCMonth() + 1) * 100 + time.getUTCDate();
  const peak = workHours && !calendar.some(([start, end]) => day >= start && day <= end);
  return {
    input_rate: peak ? 2e-6 : 1e-6,
    cached_input_rate: peak ? 0.04e-6 : 0.02e-6,
    output_rate: peak ? 8e-6 : 4e-6,
  };
}

function valid(value?: number | null) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

// Resolve once at request start. Completion and retries use the persisted snapshot.
export function resolvePrice(
  model: string,
  resolution = '',
  now = new Date(),
  overrides: Overrides = ACCOUNT_PRICES,
): ModelPrice | undefined {
  if (!Object.prototype.hasOwnProperty.call(AI_PRICING.MODELS, model)) return undefined;
  const base = AI_PRICING.MODELS[model];
  if (!base.billable) return { ...base, source: 'free' };
  const custom = overrides[model];
  if (base.unit === 'token') {
    const official = flashPrices(now);
    const keys = ['input_rate', 'cached_input_rate', 'output_rate'] as const;
    const rates: Override = {};
    const sources = new Set<string>();
    for (const key of keys) {
      const account = valid(custom?.[key]);
      sources.add(
        account !== undefined ? 'account' : official[key] !== undefined ? 'official' : 'pending',
      );
      Object.assign(rates, { [key]: account ?? official[key] ?? null });
    }
    return { ...base, ...rates, source: sources.size === 1 ? [...sources][0] : 'mixed' };
  }
  const tier = resolution.trim().toLowerCase();
  const account = valid(custom?.resolutions?.[tier]) ?? valid(custom?.rate);
  const rate = account ?? base.resolutions?.[tier] ?? base.rate;
  return {
    ...base,
    resolutions: undefined,
    rate,
    source: account !== undefined ? 'account' : rate === null ? 'pending' : 'official',
  };
}
