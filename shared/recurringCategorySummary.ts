export type RecurringTrendForCategory = { itemName: string; occurrences: number; totalAbsVariance: number; isRecurring: boolean };

export function summarizeRecurringFlagsByCategory(trends: RecurringTrendForCategory[], categoryByItemName: Map<string, string | null | undefined>) {
  const grouped = new Map<string, { category: string; recurringItems: number; totalOccurrences: number; totalAbsVariance: number; itemNames: string[] }>();
  for (const trend of trends) {
    if (!trend.isRecurring) continue;
    const category = categoryByItemName.get(trend.itemName.toLowerCase()) || "Uncategorized";
    const group = grouped.get(category) ?? { category, recurringItems: 0, totalOccurrences: 0, totalAbsVariance: 0, itemNames: [] };
    group.recurringItems += 1;
    group.totalOccurrences += trend.occurrences;
    group.totalAbsVariance += trend.totalAbsVariance;
    group.itemNames.push(trend.itemName);
    grouped.set(category, group);
  }
  return Array.from(grouped.values()).map((group) => ({ ...group, totalAbsVariance: Number(group.totalAbsVariance.toFixed(3)) })).sort((a, b) => b.recurringItems - a.recurringItems || b.totalOccurrences - a.totalOccurrences || b.totalAbsVariance - a.totalAbsVariance);
}
