import { describe, expect, it } from "vitest";
import { buildRecurringDiscrepancyCsv } from "./recurringDiscrepancyReport";

describe("recurring discrepancy CSV report", () => {
  it("includes period, category totals, flags, and manager decisions", () => {
    const csv = buildRecurringDiscrepancyCsv({
      from: "2026-08-01", to: "2026-08-07",
      categories: [{ category: "Kitchen", recurringItems: 1, totalOccurrences: 3, totalAbsVariance: 2.5, itemNames: ["Milk"] }],
      trends: [{ itemName: "Milk", occurrences: 3, totalAbsVariance: 2.5, leadingDirection: "short", isRecurring: true, recommendation: "Review counts" }],
      reviews: [{ itemName: "Milk", occurrenceCount: 3, action: "review", note: "Check closing", reviewedByName: "Manager", reviewedAt: new Date("2026-08-07T10:00:00Z") }],
    });
    expect(csv).toContain('"2026-08-01 to 2026-08-07"');
    expect(csv).toContain('"Category Summary"');
    expect(csv).toContain('"Recurring Flags"');
    expect(csv).toContain('"Manager Decisions"');
    expect(csv).toContain('"Milk"');
  });
});
