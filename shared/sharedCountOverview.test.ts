import { describe, expect, it } from "vitest";
import { buildSharedCountOverview } from "./sharedCountOverview";

describe("buildSharedCountOverview", () => {
  const items = [
    { id: 1, name: "Milk", category: "Both" },
    { id: 2, name: "Coffee beans", category: "Barista" },
    { id: 3, name: "Chicken", category: "Kitchen" },
  ];
  const progress = [
    { id: 1, progressStatus: "completed", completedByName: "Ana", updatedAt: "2026-08-22T09:00:00.000Z" },
    { id: 2, progressStatus: "in_progress", startedByName: "Ben", updatedAt: "2026-08-22T09:10:00.000Z" },
  ];

  it("filters the two visible overview statuses without changing the supplied count data", () => {
    const originalItems = structuredClone(items);
    const originalProgress = structuredClone(progress);

    expect(buildSharedCountOverview(items, progress, "not_started")).toEqual([
      expect.objectContaining({ id: 2, status: "not_started", staffName: null }),
      expect.objectContaining({ id: 3, status: "not_started", staffName: null }),
    ]);
    expect(buildSharedCountOverview(items, progress, "completed")).toEqual([
      expect.objectContaining({ id: 1, status: "completed", staffName: "Ana" }),
    ]);
    expect(items).toEqual(originalItems);
    expect(progress).toEqual(originalProgress);
  });
});
