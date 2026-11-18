export type DiscrepancyEventForTrend = {
  itemName: string;
  qtyDiff: string | null;
  direction: string;
  resolvedAt: Date;
};

export const RECURRING_DISCREPANCY_THRESHOLD = 3;

export function buildDiscrepancyTrendInsights(history: DiscrepancyEventForTrend[]) {
  const byItem = new Map<string, { itemName: string; occurrences: number; totalAbsVariance: number; directions: Record<string, number>; latestResolvedAt: Date }>();
  for (const event of history) {
    const current = byItem.get(event.itemName) ?? { itemName: event.itemName, occurrences: 0, totalAbsVariance: 0, directions: {}, latestResolvedAt: event.resolvedAt };
    current.occurrences += 1;
    current.totalAbsVariance += Math.abs(Number(event.qtyDiff ?? 0));
    current.directions[event.direction] = (current.directions[event.direction] ?? 0) + 1;
    if (event.resolvedAt > current.latestResolvedAt) current.latestResolvedAt = event.resolvedAt;
    byItem.set(event.itemName, current);
  }
  return Array.from(byItem.values()).map((item) => {
    const leadingDirection = Object.entries(item.directions).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "unit_review";
    const isRecurring = item.occurrences >= RECURRING_DISCREPANCY_THRESHOLD;
    const recommendation = isRecurring
      ? "Recurring discrepancy: review recipe/portion controls, storage access, and count procedure."
      : leadingDirection === "unit_review"
        ? "Review units and item naming before the next reconciliation."
        : "Monitor in the next reconciliation and document the operational cause.";
    return { ...item, totalAbsVariance: Number(item.totalAbsVariance.toFixed(3)), leadingDirection, recommendation, isRecurring };
  }).sort((a, b) => b.occurrences - a.occurrences || b.totalAbsVariance - a.totalAbsVariance);
}
