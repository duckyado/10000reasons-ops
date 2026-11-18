import type { ConsolidationComparisonRow } from "./weeklyConsolidation";

export type ComparisonCategory = "Kitchen" | "Barista" | "Utility" | "Other";

export type ComparisonCategorySummary = {
  category: ComparisonCategory;
  totalItems: number;
  increased: number;
  decreased: number;
  unchanged: number;
  notCounted: number;
};

export type HighValueWatch = {
  inventoryItemId: number;
  sharpDropPercent: number | string;
};

export type SharpWeeklyDrop = {
  row: ConsolidationComparisonRow;
  dropPercent: number;
  thresholdPercent: number;
};

export function normalizeComparisonCategory(value: string | null | undefined): ComparisonCategory {
  const normalized = (value ?? "").trim().toLowerCase();
  if (normalized === "kitchen") return "Kitchen";
  if (normalized === "barista") return "Barista";
  if (normalized === "utility") return "Utility";
  return "Other";
}

export function buildComparisonCategorySummary(rows: ConsolidationComparisonRow[]): ComparisonCategorySummary[] {
  const categories: ComparisonCategory[] = ["Kitchen", "Barista", "Utility", "Other"];
  const summary = new Map<ComparisonCategory, ComparisonCategorySummary>(
    categories.map((category) => [category, { category, totalItems: 0, increased: 0, decreased: 0, unchanged: 0, notCounted: 0 }])
  );
  for (const row of rows) {
    const category = normalizeComparisonCategory(row.itemCategory);
    const entry = summary.get(category)!;
    entry.totalItems += 1;
    if (row.trend === "increased") entry.increased += 1;
    else if (row.trend === "decreased") entry.decreased += 1;
    else if (row.trend === "unchanged") entry.unchanged += 1;
    else entry.notCounted += 1;
  }
  return categories.map((category) => summary.get(category)!);
}

export function getDropPercent(row: ConsolidationComparisonRow): number | null {
  if (!row.baseline || !row.comparison || row.deltaTotal === null || row.deltaTotal >= 0 || row.baseline.totalCount <= 0) return null;
  return Number((Math.abs(row.deltaTotal) / row.baseline.totalCount * 100).toFixed(2));
}

export function findSharpWeeklyDrops(rows: ConsolidationComparisonRow[], watchItems: HighValueWatch[]): SharpWeeklyDrop[] {
  const thresholdByItem = new Map(watchItems.map((watch) => [watch.inventoryItemId, Number(watch.sharpDropPercent)]));
  return rows.flatMap((row) => {
    if (!row.inventoryItemId) return [];
    const thresholdPercent = thresholdByItem.get(row.inventoryItemId);
    const dropPercent = getDropPercent(row);
    if (thresholdPercent === undefined || dropPercent === null || !Number.isFinite(thresholdPercent) || dropPercent < thresholdPercent) return [];
    return [{ row, dropPercent, thresholdPercent }];
  });
}
