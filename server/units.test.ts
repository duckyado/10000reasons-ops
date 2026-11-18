import { describe, expect, it } from "vitest";
import { allocationUnitsFor, areCompatibleUnits, fromBaseAmount, toBaseAmount } from "../shared/units";

describe("portioning unit conversions", () => {
  it("converts kilograms to grams and back", () => {
    expect(toBaseAmount("1", "kg")).toBe(1000);
    expect(fromBaseAmount(250, "kg")).toBe(0.25);
  });

  it("supports compatible mass and volume allocation units", () => {
    expect(allocationUnitsFor("kg")).toEqual(["kg", "g", "lbs", "oz"]);
    expect(allocationUnitsFor("liters")).toEqual(["liters", "ml"]);
    expect(areCompatibleUnits("kg", "g")).toBe(true);
    expect(areCompatibleUnits("liters", "ml")).toBe(true);
  });

  it("does not treat distinct count units as convertible", () => {
    expect(areCompatibleUnits("pcs", "bottles")).toBe(false);
    expect(areCompatibleUnits("btl", "bottles")).toBe(true);
  });
});
