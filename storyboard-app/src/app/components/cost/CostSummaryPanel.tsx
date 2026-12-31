import { useEffect, useState } from "react";

import { type CostGroup, type CostSummary, formatCost, getProjectCost } from "../../api/cost";
import { Button } from "../ui/button";
import { BillPanel } from "./BillPanel";

export function CostSummaryPanel({ projectId }: { projectId: number }) {
  const [result, setResult] = useState<{ id: number; data?: CostSummary; error?: string } | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void getProjectCost(projectId)
      .then((response) => {
        if (active) setResult({ id: projectId, data: response });
      })
      .catch((error) => {
        if (active) setResult({ id: projectId, error: String(error.message) });
      });
    return () => {
      active = false;
    };
  }, [projectId, attempt]);
  const current = result?.id === projectId ? result : null;
  if (current?.error)
    return (
      <div role="alert">
        {current.error}
        <Button
          onClick={() => {
            setResult(null);
            setAttempt((value) => value + 1);
          }}
        >
          重试
        </Button>
      </div>
    );
  if (!current?.data) return <p>正在加载成本统计…</p>;
  const data = current.data;
  const amount = (row: CostGroup) =>
    `${formatCost(row.estimated_cost)}${row.unpriced_count && row.estimated_cost !== null && row.estimated_cost !== undefined ? "（部分金额）" : ""}`;
  const capabilities: Record<string, string> = {
    video: "视频",
    image: "图片",
    voice: "语音",
    llm: "文本",
  };
  return (
    <div>
      <p>
        累计 {data.attempts} 次 · 已知费用 {amount(data)}
      </p>
      {data.unpriced_count > 0 && <p>{data.unpriced_count} 次单价或用量待配置，费用尚不完整</p>}
      <p>
        每采用片段成本{" "}
        {data.adopted_scenes ? formatCost(data.cost_per_adopted_scene) : "暂无采用片段"}
      </p>
      <h3>按能力</h3>
      <ul>
        {data.by_capability.map((row) => (
          <li key={row.capability}>
            {capabilities[row.capability ?? ""] ?? row.capability} · {row.attempts} 次 ·{" "}
            {amount(row)}
            {data.estimated_cost && row.estimated_cost !== null
              ? `（已知费用占比 ${((row.estimated_cost / data.estimated_cost) * 100).toFixed(1)}%）`
              : ""}
          </li>
        ))}
      </ul>
      <h3>模型对比</h3>
      <table>
        <thead>
          <tr>
            <th>模型</th>
            <th>次数</th>
            <th>成功</th>
            <th>费用</th>
          </tr>
        </thead>
        <tbody>
          {data.by_model.map((row) => (
            <tr key={`${row.provider}:${row.model}`}>
              <td>{row.model}</td>
              <td>{row.attempts}</td>
              <td>{row.succeeded}</td>
              <td>{amount(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>高花费片段 Top 10</h3>
      <ol>
        {data.top_scenes.map((row) => (
          <li key={row.scene_id}>
            {row.title ?? `片段 ${row.scene_id}`} · {amount(row)}
            {data.estimated_cost && row.estimated_cost !== null
              ? `（已知费用占比 ${((row.estimated_cost / data.estimated_cost) * 100).toFixed(1)}%）`
              : ""}
          </li>
        ))}
      </ol>
      {!data.attempts && <p>尚无接入统计后的调用记录</p>}
      {data.can_read_bills && <BillPanel />}
    </div>
  );
}
