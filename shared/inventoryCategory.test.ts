import { describe, expect, it } from "vitest";
import { isVisibleInCountCategory } from "./inventoryCategory";

describe("shared inventory category visibility", () => {
  it("shows Both items in both Kitchen and Barista count views", () => {
    expect(isVisibleInCountCategory("Both", "Kitchen")).toBe(true);
    expect(isVisibleInCountCategory("Both", "Barista")).toBe(true);
  });

  it("does not place a kitchen-only or barista-only item in the other team's count", () => {
    expect(isVisibleInCountCategory("Kitchen", "Barista")).toBe(false);
    expect(isVisibleInCountCategory("Barista", "Kitchen")).toBe(false);
    expect(isVisibleInCountCategory("Both", "Utility")).toBe(false);
  });
});
