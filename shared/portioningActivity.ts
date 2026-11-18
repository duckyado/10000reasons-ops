export type PortioningAllocationActivity = { id: number; packId: number; menuItem: string; weightAllocated: string; allocationUnit: string; servingCount: number; notes: string | null; createdAt?: string | Date };
export type PortioningWasteActivity = { id: number; packId: number; quantity: string; unit: string; reason: string | null; recordedFor: string | Date; createdAt?: string | Date };
export type PortioningActivityPack = { id: number; ingredientName: string };
export type PortioningDateRange = { from?: string; to?: string };
type PortioningActivityEvent = { id: string; type: "Allocation" | "Waste"; title: string; detail: string; note: string | null; at: Date };

function dateKey(value: string | Date) { return new Date(value).toISOString().slice(0, 10); }
function isInRange(value: string | Date, range: PortioningDateRange) {
  const day = dateKey(value);
  return (!range.from || day >= range.from) && (!range.to || day <= range.to);
}

export function filterPortioningWaste(records: PortioningWasteActivity[], range: PortioningDateRange) {
  return records.filter((record) => isInRange(record.recordedFor, range));
}

export function buildPortioningActivityLog(input: { allocations: PortioningAllocationActivity[]; wasteLogs: PortioningWasteActivity[]; packs: PortioningActivityPack[]; range: PortioningDateRange }) {
  const packNames = new Map(input.packs.map((pack) => [pack.id, pack.ingredientName]));
  const allocationEvents: PortioningActivityEvent[] = input.allocations.filter((entry) => entry.createdAt && isInRange(entry.createdAt, input.range)).map((allocation) => ({
    id: `allocation-${allocation.id}`, type: "Allocation" as const, title: allocation.menuItem,
    detail: `${allocation.weightAllocated} ${allocation.allocationUnit} · ${allocation.servingCount} servings from ${packNames.get(allocation.packId) ?? "an ingredient pack"}`,
    note: allocation.notes, at: new Date(allocation.createdAt as string | Date),
  }));
  const wasteEvents: PortioningActivityEvent[] = input.wasteLogs.filter((entry) => isInRange(entry.createdAt ?? entry.recordedFor, input.range)).map((waste) => ({
    id: `waste-${waste.id}`, type: "Waste" as const, title: packNames.get(waste.packId) ?? "Ingredient pack",
    detail: `${waste.quantity} ${waste.unit} recorded as waste`, note: waste.reason, at: new Date(waste.createdAt ?? waste.recordedFor),
  }));
  return allocationEvents.concat(wasteEvents).filter((entry) => !Number.isNaN(entry.at.getTime())).sort((a, b) => b.at.getTime() - a.at.getTime());
}
