import { describe, expect, it } from "vitest";
import { groupAllocationsByPack } from "./portioningAllocations";

describe("groupAllocationsByPack", () => {
  it("makes every pack's allocations available without requiring row expansion", () => {
    const grouped = groupAllocationsByPack([{ packId: 2, id: 1 }, { packId: 1, id: 2 }, { packId: 2, id: 3 }]);
    expect(grouped.get(1)?.map((allocation) => allocation.id)).toEqual([2]);
    expect(grouped.get(2)?.map((allocation) => allocation.id)).toEqual([1, 3]);
    expect(grouped.get(3) ?? []).toEqual([]);
  });
});
