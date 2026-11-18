import { describe, expect, it } from "vitest";
import { aggregateUsageTrend, toTiDbTimestampLiteral } from "./usageTrend";

describe("toTiDbTimestampLiteral", () => {
  it("formats the cutoff without milliseconds for a TiDB TIMESTAMP literal", () => {
    expect(toTiDbTimestampLiteral(new Date("2026-08-05T09:26:40.915Z"))).toBe("2026-08-05 09:26:40");
  });

  it("aggregates daily usage without database DATE or SUM expressions", () => {
    expect(aggregateUsageTrend([
      { createdAt: "2026-08-06T02:00:00.000Z", inventoryItemId: 1, quantityUsed: "0.250" },
      { createdAt: "2026-08-06T05:00:00.000Z", inventoryItemId: 1, quantityUsed: "0.750" },
      { createdAt: "2026-08-06T05:00:00.000Z", inventoryItemId: 2, quantityUsed: "2" },
      { createdAt: "2026-08-04T05:00:00.000Z", inventoryItemId: 1, quantityUsed: "9" },
    ], new Date("2026-08-05T00:00:00.000Z"))).toEqual([
      { date: "2026-08-06", inventoryItemId: 1, totalUsed: 1 },
      { date: "2026-08-06", inventoryItemId: 2, totalUsed: 2 },
    ]);
  });
});
