import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../client/src/pages/Portioning.tsx", import.meta.url), "utf8");

describe("Portioning automatic allocation refresh contract", () => {
  it("loads shared allocations without conditioning the query on pack expansion", () => {
    expect(source).toContain("trpc.portioning.listAllocations.useQuery()");
    expect(source).toContain("allocations={allocationsByPack.get(pack.id) ?? []}");
    expect(source).not.toContain("listAllocations.useQuery(undefined, { enabled: expanded })");
  });

  it("invalidates the shared allocation list after allocation mutations", () => {
    const invalidations = source.match(/utils\.portioning\.listAllocations\.invalidate\(\)/g) ?? [];
    expect(invalidations.length).toBeGreaterThanOrEqual(4);
  });
});
