import { apiClient } from "./client";

export type CostEstimate = {
  estimated_cost?: number | null;
  currency?: string;
  price_version?: string;
};
export type CostGroup = {
  attempts: number;
  succeeded: number;
  failed: number;
  unpriced_count: number;
  estimated_cost: number | null;
  capability?: string;
  model?: string;
  provider?: string;
  scene_id?: number;
  title?: string;
};
export type CostSummary = CostGroup & {
  currency: string;
  by_capability: CostGroup[];
  by_model: CostGroup[];
  top_scenes: CostGroup[];
  adopted_scenes: number;
  cost_per_adopted_scene: number | null;
};
export const getProjectCost = (id: number) =>
  apiClient.get<CostSummary>(`/projects/${id}/cost-summary`);
export const getSceneCost = (id: number) => apiClient.get<CostSummary>(`/scenes/${id}/cost`);
export const getModelCosts = (from?: string, to?: string) =>
  apiClient.get<CostSummary>("/cost/models", { from, to });
export function formatCost(value: number | null | undefined) {
  return value === null || value === undefined ? "单价待配置" : `¥${value.toFixed(2)}`;
}
