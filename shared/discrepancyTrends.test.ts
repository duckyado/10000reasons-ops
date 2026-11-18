import { describe, expect, it } from "vitest";
import { buildDiscrepancyTrendInsights, RECURRING_DISCREPANCY_THRESHOLD } from "./discrepancyTrends";

describe("discrepancy trend insights", () => {
  it("identifies recurring items, dominant direction, and a practical corrective action", () => {
    const insights = buildDiscrepancyTrendInsights([
      { itemName: "Ground Pork", qtyDiff: "-0.500", direction: "short", resolvedAt: new Date("2026-08-01") },
      { itemName: "Ground Pork", qtyDiff: "-0.250", direction: "short", resolvedAt: new Date("2026-08-03") },
      { itemName: "Ground Pork", qtyDiff: "0.125", direction: "over", resolvedAt: new Date("2026-08-05") },
      { itemName: "Coffee Beans", qtyDiff: "0.100", direction: "over", resolvedAt: new Date("2026-08-04") },
    ]);
    expect(RECURRING_DISCREPANCY_THRESHOLD).toBe(3);
    expect(insights[0]).toMatchObject({ itemName: "Ground Pork", occurrences: 3, totalAbsVariance: 0.875, leadingDirection: "short", isRecurring: true });
    expect(insights[0]?.recommendation).toContain("Recurring discrepancy");
    expect(insights[1]).toMatchObject({ itemName: "Coffee Beans", occurrences: 1, leadingDirection: "over", isRecurring: false });
  });

  it("recommends unit review when a one-off discrepancy is caused by unit reconciliation", () => {
    const [insight] = buildDiscrepancyTrendInsights([{ itemName: "Milk", qtyDiff: null, direction: "unit_review", resolvedAt: new Date("2026-08-01") }]);
    expect(insight?.recommendation).toContain("units and item naming");
  });
});
