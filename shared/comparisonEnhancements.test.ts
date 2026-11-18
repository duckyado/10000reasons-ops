import { describe, expect, it } from "vitest";
import { buildComparisonCategorySummary, findSharpWeeklyDrops, getDropPercent, normalizeComparisonCategory } from "./comparisonEnhancements";
import type { ConsolidationComparisonRow } from "./weeklyConsolidation";

const row = (overrides: Partial<ConsolidationComparisonRow> = {}): ConsolidationComparisonRow => ({
  key: "id:1",
  inventoryItemId: 1,
  itemName: "Coffee Beans",
  itemCategory: "Barista",
  unit: "kg",
  baseline: { inventoryItemId: 1, itemName: "Coffee Beans", itemCategory: "Barista", unit: "kg", count3f: 3, count5f: 7, totalCount: 10, countedAt: "2026-09-07" },
  comparison: { inventoryItemId: 1, itemName: "Coffee Beans", itemCategory: "Barista", unit: "kg", count3f: 2, count5f: 4, totalCount: 6, countedAt: "2026-09-14" },
  delta3f: -1,
  delta5f: -3,
  deltaTotal: -4,
  trend: "decreased",
  ...overrides,
});

describe("inventory comparison enhancements", () => {
  it("normalizes categories and retains Kitchen, Barista, Utility, and Other summaries", () => {
    expect(normalizeComparisonCategory(" kitchen ")).toBe("Kitchen");
    expect(normalizeComparisonCategory("UTILITY")).toBe("Utility");
    expect(normalizeComparisonCategory("Equipment")).toBe("Other");
    const summaries = buildComparisonCategorySummary([
      row({ itemCategory: "Kitchen" }),
      row({ key: "id:2", inventoryItemId: 2, itemCategory: "Barista", trend: "increased", deltaTotal: 2 }),
      row({ key: "id:3", inventoryItemId: 3, itemCategory: "Utility", trend: "unchanged", deltaTotal: 0 }),
      row({ key: "id:4", inventoryItemId: 4, itemCategory: "Equipment", trend: "not_counted", baseline: null, comparison: null, deltaTotal: null }),
    ]);
    expect(summaries).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: "Kitchen", totalItems: 1, decreased: 1 }),
      expect.objectContaining({ category: "Barista", totalItems: 1, increased: 1 }),
      expect.objectContaining({ category: "Utility", totalItems: 1, unchanged: 1 }),
      expect.objectContaining({ category: "Other", totalItems: 1, notCounted: 1 }),
    ]));
  });

  it("finds watched drops at or over the configured threshold without treating a missing count as a drop", () => {
    expect(getDropPercent(row())).toBe(40);
    const drops = findSharpWeeklyDrops([row(), row({ key: "id:2", inventoryItemId: 2, baseline: null, comparison: null, deltaTotal: null, trend: "not_counted" })], [
      { inventoryItemId: 1, sharpDropPercent: 30 },
      { inventoryItemId: 2, sharpDropPercent: 1 },
    ]);
    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ dropPercent: 40, thresholdPercent: 30, row: expect.objectContaining({ itemName: "Coffee Beans" }) });
  });

  it("does not alert for a high-value item whose drop is below its own threshold", () => {
    expect(findSharpWeeklyDrops([row()], [{ inventoryItemId: 1, sharpDropPercent: 45 }])).toEqual([]);
  });
});
