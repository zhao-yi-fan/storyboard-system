import { Coins } from "lucide-react";
import { useEffect, useState } from "react";

import { formatCost } from "../../api/cost";
import { getSceneVideoGenerationPreview } from "../../api/scene";
import type { StoryboardVideoGenerationOptions } from "../../api/types";
import styles from "./VideoCostEstimate.module.scss";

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
  const current = result?.key === key ? result : null;
  const label = !current
    ? "预估中…"
    : current.error
      ? "预估不可用"
      : typeof current.amount === "number"
        ? `预计 ${formatCost(current.amount)}`
        : current.status === "usage_pending"
          ? "按量估算"
          : "单价待配置";
  const hint =
    current?.status === "usage_pending"
      ? "生成后按模型返回的实际用量估算费用，不代表账户剩余额度。"
      : undefined;
  return (
    <span role="status" className={styles.estimate} title={hint}>
      <Coins size={13} strokeWidth={1.7} aria-hidden="true" />
      {label}
      {hint && <span className="sr-only">{hint}</span>}
    </span>
  );
}
