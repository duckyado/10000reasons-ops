export function toTiDbTimestampLiteral(value: Date): string {
  if (Number.isNaN(value.getTime())) throw new Error("A valid date is required for the usage-trend cutoff");
  return value.toISOString().slice(0, 19).replace("T", " ");
}

type UsageRecord = { createdAt: Date | string; inventoryItemId: number; quantityUsed: string | number };

export function aggregateUsageTrend(records: UsageRecord[], since: Date) {
  const totals = new Map<string, { date: string; inventoryItemId: number; totalUsed: number }>();
  for (const record of records) {
    const createdAt = new Date(record.createdAt);
    if (Number.isNaN(createdAt.getTime()) || createdAt < since) continue;
    const date = createdAt.toISOString().slice(0, 10);
    const key = `${date}:${record.inventoryItemId}`;
    const existing = totals.get(key) ?? { date, inventoryItemId: record.inventoryItemId, totalUsed: 0 };
    existing.totalUsed += Number(record.quantityUsed);
    totals.set(key, existing);
  }
  return Array.from(totals.values())
    .map((entry) => ({ ...entry, totalUsed: Number(entry.totalUsed.toFixed(3)) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.inventoryItemId - b.inventoryItemId);
}
