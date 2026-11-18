export type ReconcileStatusFilter = "all" | "match" | "discrepancy" | "needs_review" | "missing_site" | "missing_utak";

export const RECONCILE_FILTER_LABELS: Record<ReconcileStatusFilter, string> = {
  all: "All results",
  match: "Matched",
  discrepancy: "Discrepancy",
  needs_review: "Needs review",
  missing_site: "Not in site",
  missing_utak: "Not in Utak",
};

export function filterReconcileRows<T extends { status: string }>(rows: T[], filter: ReconcileStatusFilter): T[] {
  if (filter === "all") return [...rows];
  if (filter === "discrepancy") return rows.filter((row) => row.status === "discrepancy" || row.status === "unit_mismatch");
  return rows.filter((row) => row.status === filter);
}
