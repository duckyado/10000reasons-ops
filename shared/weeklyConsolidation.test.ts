import { describe, expect, it } from "vitest";
import { addDaysISO, buildConsolidationComparison, latestWeeklyConsolidation, startOfWeekISO, summarizeConsolidationComparison } from "./weeklyConsolidation";

describe("weekly inventory consolidation", () => {
  it("uses Monday as the stable weekly boundary", () => {
    expect(startOfWeekISO("2026-09-21")).toBe("2026-09-21");
    expect(startOfWeekISO("2026-09-27")).toBe("2026-09-21");
    expect(startOfWeekISO("2026-09-20T16:30:00.000Z")).toBe("2026-09-21");
    expect(addDaysISO("2026-09-21", 7)).toBe("2026-09-28");
  });

  it("uses the latest saved count for each item in a selected week", () => {
    const snapshot = latestWeeklyConsolidation([
      { inventoryItemId: 1, itemName: "Milk", itemCategory: "Barista", unit: "liters", count3f: "2", count5f: "3", totalCount: "5", createdAt: "2026-09-21T01:00:00.000Z" },
      { inventoryItemId: 1, itemName: "Milk", itemCategory: "Barista", unit: "liters", count3f: "1", count5f: "2", totalCount: "3", createdAt: "2026-09-25T10:00:00.000Z" },
      { inventoryItemId: 2, itemName: "Coffee Beans", itemCategory: "Barista", unit: "kg", count3f: "1", count5f: "1", totalCount: "2", createdAt: "2026-09-26T10:00:00.000Z" },
      { inventoryItemId: 1, itemName: "Milk", itemCategory: "Barista", unit: "liters", count3f: "9", count5f: "9", totalCount: "18", createdAt: "2026-09-28T10:00:00.000Z" },
    ], "2026-09-21");
    expect(snapshot).toHaveLength(2);
    expect(snapshot.find((row) => row.itemName === "Milk")).toMatchObject({ count3f: 1, count5f: 2, totalCount: 3 });
  });

  it("reports increases, decreases, unchanged totals, and missing weekly counts without treating missing as zero", () => {
    const rows = buildConsolidationComparison([
      { inventoryItemId: 1, itemName: "Milk", itemCategory: "Barista", unit: "liters", count3f: 1, count5f: 4, totalCount: 5, countedAt: "2026-09-21" },
      { inventoryItemId: 2, itemName: "Coffee", itemCategory: "Barista", unit: "kg", count3f: 1, count5f: 1, totalCount: 2, countedAt: "2026-09-21" },
      { inventoryItemId: 3, itemName: "Sugar", itemCategory: "Kitchen", unit: "kg", count3f: 3, count5f: 0, totalCount: 3, countedAt: "2026-09-21" },
    ], [
      { inventoryItemId: 1, itemName: "Milk", itemCategory: "Barista", unit: "liters", count3f: 1, count5f: 2, totalCount: 3, countedAt: "2026-09-28" },
      { inventoryItemId: 2, itemName: "Coffee", itemCategory: "Barista", unit: "kg", count3f: 2, count5f: 1, totalCount: 3, countedAt: "2026-09-28" },
      { inventoryItemId: 4, itemName: "Tea", itemCategory: "Barista", unit: "bags", count3f: 5, count5f: 0, totalCount: 5, countedAt: "2026-09-28" },
    ]);
    expect(rows.find((row) => row.itemName === "Milk")).toMatchObject({ deltaTotal: -2, trend: "decreased" });
    expect(rows.find((row) => row.itemName === "Coffee")).toMatchObject({ deltaTotal: 1, trend: "increased" });
    expect(rows.find((row) => row.itemName === "Sugar")).toMatchObject({ deltaTotal: null, trend: "not_counted" });
    expect(summarizeConsolidationComparison(rows)).toEqual({ increased: 1, decreased: 1, unchanged: 0, notCounted: 2 });
  });
});
