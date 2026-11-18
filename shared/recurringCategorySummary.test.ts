import { describe, expect, it } from "vitest";
import { summarizeRecurringFlagsByCategory } from "./recurringCategorySummary";

describe("recurring discrepancy category summary", () => {
  it("groups only recurring flags by current inventory category", () => {
    const summary = summarizeRecurringFlagsByCategory([
      { itemName: "Milk", occurrences: 4, totalAbsVariance: 6, isRecurring: true },
      { itemName: "Espresso", occurrences: 3, totalAbsVariance: 2, isRecurring: true },
      { itemName: "Bread", occurrences: 1, totalAbsVariance: 1, isRecurring: false },
    ], new Map([["milk", "Barista"], ["espresso", "Barista"], ["bread", "Kitchen"]]));
    expect(summary).toEqual([{ category: "Barista", recurringItems: 2, totalOccurrences: 7, totalAbsVariance: 8, itemNames: ["Milk", "Espresso"] }]);
  });

  it("keeps unmatched historical items visible as Uncategorized", () => {
    expect(summarizeRecurringFlagsByCategory([{ itemName: "Retired Syrup", occurrences: 3, totalAbsVariance: 1.5, isRecurring: true }], new Map())).toMatchObject([{ category: "Uncategorized", recurringItems: 1 }]);
  });
});
