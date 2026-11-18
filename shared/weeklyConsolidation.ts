export type CountHistoryConsolidationRow = {
  inventoryItemId: number | null;
  itemName: string | null;
  itemCategory: string | null;
  unit: string | null;
  count3f: string | number;
  count5f: string | number;
  totalCount: string | number;
  createdAt: Date | string;
};

export type WeeklyConsolidationRow = {
  inventoryItemId: number | null;
  itemName: string;
  itemCategory: string | null;
  unit: string | null;
  count3f: number;
  count5f: number;
  totalCount: number;
  countedAt: Date | string;
};

export type ConsolidationComparisonRow = {
  key: string;
  inventoryItemId: number | null;
  itemName: string;
  itemCategory: string | null;
  unit: string | null;
  baseline: WeeklyConsolidationRow | null;
  comparison: WeeklyConsolidationRow | null;
  delta3f: number | null;
  delta5f: number | null;
  deltaTotal: number | null;
  trend: "increased" | "decreased" | "unchanged" | "not_counted";
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function isoDate(value: Date | string) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function startOfWeekISO(value: Date | string) {
  const date = new Date(`${isoDate(value)}T12:00:00.000Z`);
  const day = date.getUTCDay();
  const daysSinceMonday = day === 0 ? 6 : day - 1;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  return date.toISOString().slice(0, 10);
}

export function addDaysISO(dateValue: string, days: number) {
  const date = new Date(`${dateValue}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatConsolidationWeek(weekStart: string) {
  const start = new Date(`${weekStart}T12:00:00.000Z`);
  const end = new Date(`${addDaysISO(weekStart, 6)}T12:00:00.000Z`);
  const format = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric" });
  return `${format.format(start)} – ${format.format(end)}`;
}

export function consolidationKey(row: { inventoryItemId: number | null; itemName: string | null }) {
  return row.inventoryItemId ? `id:${row.inventoryItemId}` : `name:${(row.itemName ?? "Unknown item").trim().toLowerCase()}`;
}

export function latestWeeklyConsolidation(rows: CountHistoryConsolidationRow[], weekStart: string): WeeklyConsolidationRow[] {
  const weekEnd = addDaysISO(weekStart, 7);
  const latestByItem = new Map<string, CountHistoryConsolidationRow>();
  for (const row of rows) {
    const countDate = isoDate(row.createdAt);
    if (countDate < weekStart || countDate >= weekEnd) continue;
    const key = consolidationKey(row);
    const existing = latestByItem.get(key);
    if (!existing || new Date(row.createdAt).getTime() > new Date(existing.createdAt).getTime()) latestByItem.set(key, row);
  }
  return Array.from(latestByItem.values())
    .map((row) => ({
      inventoryItemId: row.inventoryItemId,
      itemName: row.itemName ?? "Unknown item",
      itemCategory: row.itemCategory,
      unit: row.unit,
      count3f: Number(row.count3f) || 0,
      count5f: Number(row.count5f) || 0,
      totalCount: Number(row.totalCount) || 0,
      countedAt: row.createdAt,
    }))
    .sort((a, b) => a.itemName.localeCompare(b.itemName));
}

export function buildConsolidationComparison(baselineRows: WeeklyConsolidationRow[], comparisonRows: WeeklyConsolidationRow[]): ConsolidationComparisonRow[] {
  const baselineByKey = new Map(baselineRows.map((row) => [consolidationKey(row), row]));
  const comparisonByKey = new Map(comparisonRows.map((row) => [consolidationKey(row), row]));
  const keys = Array.from(new Set([...Array.from(baselineByKey.keys()), ...Array.from(comparisonByKey.keys())]));
  return keys
    .map((key) => {
      const baseline = baselineByKey.get(key) ?? null;
      const comparison = comparisonByKey.get(key) ?? null;
      const identity = comparison ?? baseline!;
      const delta3f = baseline && comparison ? Number((comparison.count3f - baseline.count3f).toFixed(3)) : null;
      const delta5f = baseline && comparison ? Number((comparison.count5f - baseline.count5f).toFixed(3)) : null;
      const deltaTotal = baseline && comparison ? Number((comparison.totalCount - baseline.totalCount).toFixed(3)) : null;
      const trend: ConsolidationComparisonRow["trend"] = deltaTotal === null ? "not_counted" : deltaTotal > 0 ? "increased" : deltaTotal < 0 ? "decreased" : "unchanged";
      return {
        key,
        inventoryItemId: identity.inventoryItemId,
        itemName: identity.itemName,
        itemCategory: identity.itemCategory,
        unit: comparison?.unit ?? baseline?.unit ?? null,
        baseline,
        comparison,
        delta3f,
        delta5f,
        deltaTotal,
        trend,
      };
    })
    .sort((a, b) => a.itemName.localeCompare(b.itemName));
}

export function summarizeConsolidationComparison(rows: ConsolidationComparisonRow[]) {
  return rows.reduce(
    (summary, row) => {
      if (row.trend === "increased") summary.increased += 1;
      else if (row.trend === "decreased") summary.decreased += 1;
      else if (row.trend === "unchanged") summary.unchanged += 1;
      else summary.notCounted += 1;
      return summary;
    },
    { increased: 0, decreased: 0, unchanged: 0, notCounted: 0 }
  );
}
