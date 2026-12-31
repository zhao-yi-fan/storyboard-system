import { useEffect, useState } from "react";

import { formatCost } from "../../api/cost";
import { getSceneVideoGenerationPreview } from "../../api/scene";
import type { StoryboardVideoGenerationOptions } from "../../api/types";

export function VideoCostEstimate({
  sceneId,
  options,
}: {
  sceneId: number;
  options: StoryboardVideoGenerationOptions;
}) {
  const key = JSON.stringify([sceneId, options]);
  const [result, setResult] = useState<{
    key: string;
    amount?: number | null;
    status?: string;
    error?: boolean;
  } | null>(null);
  useEffect(() => {
    let active = true;
    const [id, params] = JSON.parse(key) as [number, StoryboardVideoGenerationOptions];
    const timer = window.setTimeout(() => {
      void getSceneVideoGenerationPreview(id, params)
        .then((response) => {
          if (active)
            setResult({ key, amount: response.estimated_cost, status: response.cost_status });
        })
        .catch(() => {
          if (active) setResult({ key, error: true });
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [key]);
  if (result?.key !== key) return <p role="status">正在预估花费…</p>;
  return (
    <p role="status">
      {result.error
        ? "花费预估暂不可用"
        : result.amount === null || result.amount === undefined
          ? result.status === "usage_pending"
            ? "用量返回后计费"
            : "单价待配置"
          : `预计 ${formatCost(result.amount)}`}
    </p>
  );
}
