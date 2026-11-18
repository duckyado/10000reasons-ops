export const LOW_REMAINING_PERCENT = 20;

type AllocationForInsights = { menuItem: string; servingCount: number };
type WasteForInsights = { quantity: string | number; unit: string };

export function isLowRemainingPercent(remainingBase: number, totalBase: number): boolean {
  if (totalBase <= 0) return false;
  const percentage = (remainingBase / totalBase) * 100;
  return percentage > 0 && percentage <= LOW_REMAINING_PERCENT;
}

export function packMatchesMenuItemSearch(ingredientName: string, allocations: AllocationForInsights[], query: string): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;
  return ingredientName.toLowerCase().includes(normalizedQuery)
    || allocations.some((allocation) => allocation.menuItem.toLowerCase().includes(normalizedQuery));
}

export function summarizeDailyPortioning(allocations: AllocationForInsights[], wasteLogs: WasteForInsights[]) {
  const wasteByUnit = wasteLogs.reduce<Record<string, number>>((totals, waste) => {
    totals[waste.unit] = (totals[waste.unit] ?? 0) + Number(waste.quantity);
    return totals;
  }, {});
  return {
    allocationEntries: allocations.length,
    servingsPlanned: allocations.reduce((total, allocation) => total + allocation.servingCount, 0),
    menuItemsPortioned: new Set(allocations.map((allocation) => allocation.menuItem)).size,
    wasteEntries: wasteLogs.length,
    wasteByUnit,
  };
}
