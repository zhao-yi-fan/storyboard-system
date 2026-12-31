import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as cost from "../../api/cost";
import { CostSummaryPanel } from "./CostSummaryPanel";

const summary = (amount: number | null): cost.CostSummary => ({
  attempts: 1,
  succeeded: 1,
  failed: 0,
  unpriced_count: amount === null ? 1 : 0,
  estimated_cost: amount,
  currency: "CNY",
  adopted_scenes: 0,
  cost_per_adopted_scene: null,
  by_capability: [],
  by_model: [],
  top_scenes: [],
});
afterEach(() => vi.restoreAllMocks());
describe("project cost results", () => {
  it("distinguishes an unconfigured price from a free call", async () => {
    vi.spyOn(cost, "getProjectCost").mockResolvedValue(summary(null));
    render(<CostSummaryPanel projectId={1} />);
    expect(await screen.findByText(/已知费用 单价待配置/)).toBeInTheDocument();
    expect(cost.formatCost(0)).toBe("¥0.00");
    expect(screen.getByText(/暂无采用片段/)).toBeInTheDocument();
  });
  it("ignores the previous project response after switching targets", async () => {
    let finishFirst: ((value: cost.CostSummary) => void) | undefined;
    vi.spyOn(cost, "getProjectCost").mockImplementation((id) =>
      id === 1
        ? new Promise((resolve) => {
            finishFirst = resolve;
          })
        : Promise.resolve(summary(8)),
    );
    const view = render(<CostSummaryPanel projectId={1} />);
    view.rerender(<CostSummaryPanel projectId={2} />);
    expect(await screen.findByText(/已知费用 ¥8.00/)).toBeInTheDocument();
    await act(async () => {
      finishFirst?.(summary(99));
    });
    expect(screen.queryByText(/¥99.00/)).not.toBeInTheDocument();
  });
});
