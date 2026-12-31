'use strict';

import type { ProviderUsage } from './ai_usage_cost';
import { resolveUsageModel } from './ai_usage_cost';

export type UsageHooks = {
  onUsage?: (usage: ProviderUsage) => unknown;
  onTaskCreated?: (taskId: string) => unknown;
};

type TrackingContext = {
  service: {
    aiUsage?: {
      track: (
        input: Record<string, unknown>,
        invoke: (hooks: UsageHooks) => Promise<any>,
        taskId?: string,
      ) => Promise<any>;
    };
  };
  state?: { currentUser?: { id: number } };
  app: {
    config?: { storyboard?: Record<string, unknown> };
    mysqlPool: { query: (sql: string, params: unknown[]) => Promise<any> };
    logger: { error: (...args: unknown[]) => void };
  };
};

export async function trackUsage<T>(
  ctx: TrackingContext,
  input: Record<string, unknown>,
  invoke: (hooks: UsageHooks) => Promise<T>,
  taskId?: string,
): Promise<T> {
  if (!ctx.service.aiUsage) return invoke({});
  // Resolve ownership before observing the provider call. Lookup failure only disables this observation.
  const request = input.request_params as Record<string, unknown> | undefined;
  let owner = {
    ...input,
    model: resolveUsageModel(
      ctx.app.config?.storyboard ?? {},
      String(input.model ?? ''),
      String(input.provider),
      request?.use_first_frame !== false,
    ),
    user_id: ctx.state?.currentUser?.id,
  };
  try {
    const kind = String(input.target_type);
    const queries: Record<string, string> = {
      scene:
        'SELECT p.id AS project_id, p.user_id, s.id AS scene_id FROM scenes s JOIN projects p ON p.id = s.project_id WHERE s.id = ?',
      storyboard:
        'SELECT p.id AS project_id, p.user_id, s.id AS scene_id FROM storyboards b JOIN scenes s ON s.id = b.scene_id JOIN projects p ON p.id = s.project_id WHERE b.id = ?',
      character:
        'SELECT p.id AS project_id, p.user_id FROM characters e JOIN projects p ON p.id = e.project_id WHERE e.id = ?',
      asset:
        'SELECT p.id AS project_id, p.user_id FROM assets e JOIN projects p ON p.id = e.project_id WHERE e.id = ?',
      project: 'SELECT id AS project_id, user_id FROM projects WHERE id = ?',
    };
    if (input.target_id && queries[kind]) {
      const [rows] = await ctx.app.mysqlPool.query(queries[kind], [input.target_id]);
      if (rows[0]) owner = { ...owner, ...rows[0] };
    }
  } catch (error) {
    ctx.app.logger.error('[ai-usage] ownership lookup failed: %s', (error as Error).message);
    return invoke({});
  }
  return ctx.service.aiUsage.track(owner, invoke, taskId);
}
