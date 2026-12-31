'use strict';

import { DEFAULT_PROVIDER_MODEL } from '../../config/shared/constants';
import { AI_PRICING, type ModelPrice,resolvePrice } from '../../config/shared/pricing';
import { VIDEO_MODEL } from './domain_constants';

export type ProviderUsage = {
  quantity?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cached_input_tokens?: number | null;
  raw_usage?: unknown;
};

export function estimateUsageCost(
  model: string,
  usage: ProviderUsage,
  status: string,
  resolution?: string,
  price: ModelPrice | undefined = resolvePrice(model, resolution),
) {
  let cost: number | null = null;
  if ((price && !price.billable) || (status === 'failed' && !price?.charge_on_failure)) {
    cost = 0;
  } else if (price && status !== 'timeout') {
    if (price.unit === 'token') {
      const input = usage.input_tokens;
      const output = usage.output_tokens;
      const cached = usage.cached_input_tokens ?? 0;
      if (
        input !== null &&
        input !== undefined &&
        output !== null &&
        output !== undefined &&
        cached <= input &&
        ((usage.cached_input_tokens !== null && usage.cached_input_tokens !== undefined) ||
          price.input_rate === price.cached_input_rate) &&
        price.input_rate !== null &&
        price.input_rate !== undefined &&
        price.output_rate !== null &&
        price.output_rate !== undefined &&
        (!cached || (price.cached_input_rate !== null && price.cached_input_rate !== undefined))
      ) {
        cost =
          (input - cached) * price.input_rate +
          cached * (price.cached_input_rate ?? 0) +
          output * price.output_rate;
      }
    } else {
      const rate =
        resolution && price.resolutions ? price.resolutions[resolution.toLowerCase()] : price.rate;
      if (
        rate !== null &&
        rate !== undefined &&
        usage.quantity !== null &&
        usage.quantity !== undefined
      )
        cost = rate * usage.quantity;
    }
  }
  if (cost !== null && cost !== undefined && (!Number.isFinite(cost) || cost < 0)) cost = null;
  return {
    estimated_cost: cost === null || cost === undefined ? null : Number(cost.toFixed(6)),
    currency: AI_PRICING.CURRENCY,
    price_version: AI_PRICING.VERSION,
    unit_price: price ?? null,
    usage_unit: price?.unit ?? null,
    billable: price?.billable ?? true,
  };
}

export function previewUsageCost(model: string, quantity?: number, resolution?: string) {
  const price = resolvePrice(model, resolution);
  const usableQuantity = price?.unit === 'video_token' || price?.unit === 'token' ? null : quantity;
  const result = estimateUsageCost(
    model,
    { quantity: usableQuantity },
    'succeeded',
    resolution,
    price,
  );
  const rate =
    price?.resolutions && resolution ? price.resolutions[resolution.toLowerCase()] : price?.rate;
  let costStatus = 'price_pending';
  if (result.estimated_cost !== null) costStatus = 'estimated';
  else if (rate !== null && rate !== undefined) costStatus = 'usage_pending';
  return {
    cost_status: costStatus,
    estimated_cost: result.estimated_cost,
    currency: result.currency,
    price_version: result.price_version,
  };
}

export function resolveUsageModel(
  config: Record<string, unknown>,
  model: string,
  provider: string,
  useFirstFrame = true,
) {
  if (model === VIDEO_MODEL.SEEDANCE_2)
    return String(config.seedanceModel || DEFAULT_PROVIDER_MODEL.SEEDANCE);
  if (provider === 'dashscope' && model === VIDEO_MODEL.WAN_2_7_I2V && !useFirstFrame)
    return String(config.wanxTextVideoModel || DEFAULT_PROVIDER_MODEL.WANX_TEXT_VIDEO);
  return model;
}
