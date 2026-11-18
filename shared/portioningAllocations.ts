export type PackAllocationRecord = { packId: number };

export function groupAllocationsByPack<T extends PackAllocationRecord>(allocations: T[]): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const allocation of allocations) {
    const entries = groups.get(allocation.packId) ?? [];
    entries.push(allocation);
    groups.set(allocation.packId, entries);
  }
  return groups;
}
