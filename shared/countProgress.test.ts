import { describe, expect, it } from "vitest";
import { summarizeCountSessionProgress } from "./countProgress";

describe("count-session progress", () => {
  it("preserves each item status, contributors, and latest update time for the shared team", () => {
    const inProgressAt = new Date("2026-08-19T04:20:00.000Z");
    const completedAt = new Date("2026-08-19T04:25:00.000Z");
    const result = summarizeCountSessionProgress(
      [
        { id: 1, name: "Coffee Beans", category: "Barista", unit: "g" },
        { id: 2, name: "Whole Milk", category: "Both", unit: "ml" },
        { id: 3, name: "Pasta", category: "Kitchen", unit: "g" },
      ],
      [
        { inventoryItemId: 1, status: "in_progress", startedAt: inProgressAt, startedById: 12, startedByName: "Alex", completedAt: null, completedById: null, completedByName: null, updatedAt: inProgressAt, contributors: [{ userId: 12, name: "Alex", contributedAt: inProgressAt }] },
        { inventoryItemId: 2, status: "completed", startedAt: completedAt, startedById: 8, startedByName: "Mia", completedAt, completedById: 8, completedByName: "Mia", updatedAt: completedAt, contributors: [{ userId: 8, name: "Mia", contributedAt: completedAt }, { userId: 11, name: "Noah", contributedAt: completedAt }] },
      ]
    );

    expect(result).toMatchObject({ completedCount: 1, inProgressCount: 1, notStartedCount: 1, outstandingCount: 2 });
    expect(result.items[0]).toMatchObject({ progressStatus: "in_progress", startedByName: "Alex", updatedAt: inProgressAt });
    expect(result.items[1]).toMatchObject({ progressStatus: "completed", completedByName: "Mia", updatedAt: completedAt });
    expect(result.items[1]?.contributors.map((contributor) => contributor.name)).toEqual(["Mia", "Noah"]);
    expect(result.items[2]).toMatchObject({ progressStatus: "not_started", startedByName: null, updatedAt: null });
  });
});
