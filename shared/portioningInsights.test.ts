import { describe, expect, it } from "vitest";
import { isLowRemainingPercent, packMatchesMenuItemSearch, summarizeDailyPortioning } from "./portioningInsights";

describe("portioning insights", () => {
  it("flags positive remaining quantities at or below the low-remaining threshold", () => {
    expect(isLowRemainingPercent(200, 1000)).toBe(true);
    expect(isLowRemainingPercent(201, 1000)).toBe(false);
    expect(isLowRemainingPercent(0, 1000)).toBe(false);
  });

  it("matches packs by ingredient or allocated menu item", () => {
    const allocations = [{ menuItem: "Lumpia", servingCount: 20 }];
    expect(packMatchesMenuItemSearch("Ground Pork", allocations, "lumpia")).toBe(true);
    expect(packMatchesMenuItemSearch("Ground Pork", allocations, "pork")).toBe(true);
    expect(packMatchesMenuItemSearch("Ground Pork", allocations, "coffee")).toBe(false);
  });

  it("summarizes daily allocation servings and waste by unit", () => {
    expect(summarizeDailyPortioning([{ menuItem: "Lumpia", servingCount: 20 }, { menuItem: "Lumpia", servingCount: 10 }], [{ quantity: "0.250", unit: "kg" }, { quantity: "50", unit: "g" }])).toEqual({
      allocationEntries: 2,
      servingsPlanned: 30,
      menuItemsPortioned: 1,
      wasteEntries: 2,
      wasteByUnit: { kg: 0.25, g: 50 },
    });
  });
});
