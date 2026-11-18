import { describe, expect, it } from "vitest";
import { summarizeWasteByItem } from "./portioningWasteBreakdown";

describe("portioning waste by item", () => {
  it("groups waste by ingredient, unit, and preparation reason", () => {
    const summary = summarizeWasteByItem([
      { packId: 1, quantity: "0.2", unit: "kg", reason: "Preparation trim", recordedFor: "2026-08-19" },
      { packId: 1, quantity: "0.1", unit: "kg", reason: "Preparation trim", recordedFor: "2026-08-19" },
      { packId: 1, quantity: "0.05", unit: "kg", reason: "Spoilage", recordedFor: "2026-08-19" },
    ], [{ id: 1, ingredientName: "Chicken", totalWeight: "2", unit: "kg", purchaseCost: "400" }]);
    expect(summary).toEqual([{ itemName: "Chicken", unit: "kg", totalQuantity: 0.35, entries: 3, estimatedCost: 70, costedEntries: 3, uncostedEntries: 0, reasons: [{ reason: "Preparation trim", quantity: 0.3, entries: 2 }, { reason: "Spoilage", quantity: 0.05, entries: 1 }] }]);
  });

  it("marks cost as unavailable when a pack has no recorded purchase cost", () => {
    const summary = summarizeWasteByItem([{ packId: 1, quantity: "0.1", unit: "kg", reason: null, recordedFor: "2026-08-19" }], [{ id: 1, ingredientName: "Chicken", totalWeight: "2", unit: "kg", purchaseCost: null }]);
    expect(summary[0]).toMatchObject({ estimatedCost: null, costedEntries: 0, uncostedEntries: 1 });
  });
});
