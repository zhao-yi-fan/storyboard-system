import { useEffect, useState } from "react";

import { type CostSummary, formatCost, getSceneCost } from "../../api/cost";

export function SceneCostLabel({ sceneId, revision }: { sceneId: number; revision: string }) {
  const [result, setResult] = useState<{ id: number; data?: CostSummary; error?: string } | null>(
    null,
  );
  useEffect(() => {
    if (!Number.isSafeInteger(sceneId) || sceneId <= 0) return;
    let active = true;
    let loading = false;
    const load = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const response = await getSceneCost(sceneId);
        if (active) setResult({ id: sceneId, data: response });
      } catch {
        if (active) setResult({ id: sceneId, error: "成本统计加载失败" });
      } finally {
        loading = false;
      }
    };
    void load();
    const timer = revision.includes("generating")
      ? window.setInterval(() => void load(), 5000)
      : undefined;
    const onVisible = () => {
      void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sceneId, revision]);
  if (!Number.isSafeInteger(sceneId) || sceneId <= 0) return null;
  if (!result || result.id !== sceneId) return <span>正在加载花费…</span>;
  if (result.error) return <span role="status">{result.error}，稍后自动重试</span>;
  return (
    <span>
      累计 {result.data?.attempts ?? 0} 次 · {formatCost(result.data?.estimated_cost)}
      {result.data?.unpriced_count &&
      result.data.estimated_cost !== null &&
      result.data.estimated_cost !== undefined
        ? "（部分金额）"
        : ""}
    </span>
  );
}
