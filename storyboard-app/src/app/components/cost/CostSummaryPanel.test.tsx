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

it("keeps account payments separate from project estimates and hides bills by default", async () => {
  const bills = vi
    .spyOn(cost, "getBills")
    .mockResolvedValue({
      period: "2026-07",
      synced_at: "2026-07-31 00:00:00",
      failed: true,
      rows: [
        {
          day: "2026-07-10",
          model: "seedream",
          estimate: null,
          attempts: 0,
          difference: null,
          bill: { quantity: 4, deducted_quantity: 2, theoretical: 1, deduction: 0.5, paid: 0.4 },
        },
      ],
    });
  vi.spyOn(cost, "getProjectCost")
    .mockResolvedValueOnce(summary(8))
    .mockResolvedValueOnce({ ...summary(7), can_read_bills: true });
  const view = render(<CostSummaryPanel projectId={7} />);
  expect(await screen.findByText(/已知费用 ¥8.00/)).toBeInTheDocument();
  expect(bills).not.toHaveBeenCalled();
  view.rerender(<CostSummaryPanel projectId={8} />);
  expect(await screen.findByText(/最近同步失败/)).toBeInTheDocument();
  expect(screen.getByText(/已知费用 ¥7.00/)).toBeInTheDocument();
  expect(screen.getByText(/实际支付/)).toHaveTextContent("¥0.40");
});
