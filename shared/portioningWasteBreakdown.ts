import { toBaseAmount } from "./units";

export type PortioningWasteRecord = { packId: number; quantity: string; unit: string; reason: string | null; recordedFor: string | Date };
export type PortioningPackReference = { id: number; ingredientName: string; totalWeight?: string; unit?: string; purchaseCost?: string | null };

export function summarizeWasteByItem(records: PortioningWasteRecord[], packs: PortioningPackReference[]) {
  const packReferences = new Map(packs.map((pack) => [pack.id, pack]));
  const grouped = new Map<string, { itemName: string; unit: string; totalQuantity: number; entries: number; estimatedCost: number; costedEntries: number; uncostedEntries: number; reasons: Map<string, { quantity: number; entries: number }> }>();
  for (const record of records) {
    const pack = packReferences.get(record.packId);
    const itemName = pack?.ingredientName ?? "Removed ingredient pack";
    const unit = record.unit || "unit";
    const key = `${itemName.toLowerCase()}::${unit}`;
    const entry = grouped.get(key) ?? { itemName, unit, totalQuantity: 0, entries: 0, estimatedCost: 0, costedEntries: 0, uncostedEntries: 0, reasons: new Map() };
    const quantity = Number(record.quantity) || 0;
    const reason = record.reason?.trim() || "Unspecified preparation loss";
    entry.totalQuantity += quantity;
    entry.entries += 1;
    const purchaseCost = Number(pack?.purchaseCost);
    const totalBase = pack?.totalWeight && pack?.unit ? toBaseAmount(pack.totalWeight, pack.unit) : 0;
    const hasPurchaseCost = pack?.purchaseCost !== null && pack?.purchaseCost !== undefined && pack.purchaseCost !== "";
    if (hasPurchaseCost && Number.isFinite(purchaseCost) && purchaseCost >= 0 && totalBase > 0) {
      entry.estimatedCost += (toBaseAmount(record.quantity, record.unit) / totalBase) * purchaseCost;
      entry.costedEntries += 1;
    } else {
      entry.uncostedEntries += 1;
    }
    const reasonEntry = entry.reasons.get(reason) ?? { quantity: 0, entries: 0 };
    reasonEntry.quantity += quantity;
    reasonEntry.entries += 1;
    entry.reasons.set(reason, reasonEntry);
    grouped.set(key, entry);
  }
  return Array.from(grouped.values()).map((entry) => ({
    itemName: entry.itemName,
    unit: entry.unit,
    totalQuantity: Number(entry.totalQuantity.toFixed(3)),
    entries: entry.entries,
    estimatedCost: entry.costedEntries ? Number(entry.estimatedCost.toFixed(2)) : null,
    costedEntries: entry.costedEntries,
    uncostedEntries: entry.uncostedEntries,
    reasons: Array.from(entry.reasons.entries()).map(([reason, value]) => ({ reason, quantity: Number(value.quantity.toFixed(3)), entries: value.entries })).sort((a, b) => b.quantity - a.quantity),
  })).sort((a, b) => b.totalQuantity - a.totalQuantity || a.itemName.localeCompare(b.itemName));
}
