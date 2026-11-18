import { describe, expect, it } from "vitest";
import { buildPortioningActivityLog, filterPortioningWaste } from "./portioningActivity";
import { summarizeWasteByItem } from "./portioningWasteBreakdown";

describe("portioning activity log", () => {
  const packs = [{ id: 1, ingredientName: "Chicken" }];
  const waste = [{ id: 2, packId: 1, quantity: "0.2", unit: "kg", reason: "Preparation trim", recordedFor: "2026-08-19", createdAt: "2026-08-19T13:00:00Z" }];
  const allocations = [{ id: 1, packId: 1, menuItem: "Chicken Rice", weightAllocated: "1", allocationUnit: "kg", servingCount: 5, notes: null, createdAt: "2026-08-19T10:00:00Z" }];

  it("merges allocation and waste entries in descending chronological order", () => {
    const history = buildPortioningActivityLog({ allocations, wasteLogs: waste, packs, range: { from: "2026-08-19", to: "2026-08-19" } });
    expect(history.map((entry) => entry.type)).toEqual(["Waste", "Allocation"]);
    expect(history[0]?.title).toBe("Chicken");
  });

  it("applies the same date range to waste rows used by the per-item breakdown", () => {
    expect(filterPortioningWaste(waste, { from: "2026-08-20", to: "2026-08-20" })).toEqual([]);
    expect(filterPortioningWaste(waste, { from: "2026-08-19", to: "2026-08-19" })).toHaveLength(1);
  });

  it("excludes out-of-range allocation and waste events from the shared activity period", () => {
    const range = { from: "2026-08-19", to: "2026-08-19" };
    const history = buildPortioningActivityLog({
      allocations: allocations.concat({ id: 3, packId: 1, menuItem: "Old dish", weightAllocated: "1", allocationUnit: "kg", servingCount: 2, notes: null, createdAt: "2026-08-18T10:00:00Z" }),
      wasteLogs: waste.concat({ id: 4, packId: 1, quantity: "0.5", unit: "kg", reason: "Old waste", recordedFor: "2026-08-18", createdAt: "2026-08-18T11:00:00Z" }),
      packs, range,
    });
    const filteredWaste = filterPortioningWaste(waste.concat({ id: 4, packId: 1, quantity: "0.5", unit: "kg", reason: "Old waste", recordedFor: "2026-08-18", createdAt: "2026-08-18T11:00:00Z" }), range);
    expect(history).toHaveLength(2);
    expect(history.every((entry) => entry.at.toISOString().startsWith("2026-08-19"))).toBe(true);
    expect(summarizeWasteByItem(filteredWaste, packs)).toMatchObject([{ itemName: "Chicken", unit: "kg", totalQuantity: 0.2, entries: 1, estimatedCost: null, uncostedEntries: 1, reasons: [{ reason: "Preparation trim", quantity: 0.2, entries: 1 }] }]);
  });
});
