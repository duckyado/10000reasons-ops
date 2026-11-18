export type RecurringCategoryExport = { category: string; recurringItems: number; totalOccurrences: number; totalAbsVariance: number; itemNames: string[] };
export type RecurringTrendExport = { itemName: string; occurrences: number; totalAbsVariance: number; leadingDirection: string; isRecurring: boolean; recommendation: string };
export type RecurringReviewExport = { itemName: string; occurrenceCount: number; action: string; note: string | null; reviewedAt: Date; reviewedByName: string | null };

const quote = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;

export function buildRecurringDiscrepancyCsv(input: { from?: string; to?: string; categories: RecurringCategoryExport[]; trends: RecurringTrendExport[]; reviews: RecurringReviewExport[] }) {
  const period = `${input.from || "All time"} to ${input.to || "Today"}`;
  const rows: unknown[][] = [
    ["Recurring Discrepancy Report", period],
    [],
    ["Category Summary"],
    ["Category", "Flagged Items", "Repeat Count", "Total Absolute Variance", "Items"],
    ...input.categories.map((entry) => [entry.category, entry.recurringItems, entry.totalOccurrences, entry.totalAbsVariance, entry.itemNames.join(" | ")]),
    [],
    ["Recurring Flags"],
    ["Item", "Occurrences", "Total Absolute Variance", "Main Direction", "Recurring", "Recommendation"],
    ...input.trends.map((trend) => [trend.itemName, trend.occurrences, trend.totalAbsVariance, trend.leadingDirection, trend.isRecurring ? "Yes" : "No", trend.recommendation]),
    [],
    ["Manager Decisions"],
    ["Item", "Occurrences at Review", "Action", "Manager Note", "Reviewed By", "Reviewed At"],
    ...input.reviews.map((review) => [review.itemName, review.occurrenceCount, review.action, review.note ?? "", review.reviewedByName ?? "", new Date(review.reviewedAt).toLocaleString()]),
  ];
  return rows.map((row) => row.map(quote).join(",")).join("\n");
}
