export type UnitGroup = "mass" | "volume" | "count" | "unknown";

const UNIT_INFO: Record<string, { group: UnitGroup; toBase: number; base: string }> = {
  kg: { group: "mass", toBase: 1000, base: "g" },
  g: { group: "mass", toBase: 1, base: "g" },
  lbs: { group: "mass", toBase: 453.59237, base: "g" },
  lb: { group: "mass", toBase: 453.59237, base: "g" },
  oz: { group: "mass", toBase: 28.349523125, base: "g" },
  liters: { group: "volume", toBase: 1000, base: "ml" },
  liter: { group: "volume", toBase: 1000, base: "ml" },
  l: { group: "volume", toBase: 1000, base: "ml" },
  ml: { group: "volume", toBase: 1, base: "ml" },
  pcs: { group: "count", toBase: 1, base: "pcs" },
  pc: { group: "count", toBase: 1, base: "pcs" },
  bottles: { group: "count", toBase: 1, base: "bottles" },
  btl: { group: "count", toBase: 1, base: "bottles" },
  boxes: { group: "count", toBase: 1, base: "boxes" },
  bags: { group: "count", toBase: 1, base: "bags" },
  cans: { group: "count", toBase: 1, base: "cans" },
  rolls: { group: "count", toBase: 1, base: "rolls" },
};

export function normalizeUnit(unit: string | null | undefined): string {
  const normalized = (unit ?? "").trim().toLowerCase();
  if (normalized === "grams" || normalized === "gram") return "g";
  if (normalized === "kilograms" || normalized === "kilogram" || normalized === "kgs") return "kg";
  if (normalized === "pieces" || normalized === "piece") return "pcs";
  if (normalized === "bottle" || normalized === "btl") return "bottles";
  return normalized;
}

export function unitGroup(unit: string | null | undefined): UnitGroup {
  return UNIT_INFO[normalizeUnit(unit)]?.group ?? "unknown";
}

export function baseUnitFor(unit: string | null | undefined): string {
  const normalized = normalizeUnit(unit);
  return UNIT_INFO[normalized]?.base ?? normalized;
}

export function areCompatibleUnits(fromUnit: string, toUnit: string): boolean {
  const normalizedFrom = normalizeUnit(fromUnit);
  const normalizedTo = normalizeUnit(toUnit);
  const fromGroup = unitGroup(normalizedFrom);
  const toGroup = unitGroup(normalizedTo);
  if (fromGroup === "unknown" || toGroup === "unknown") return normalizeUnit(fromUnit) === normalizeUnit(toUnit);
  // Countable goods do not convert across item types: pcs ≠ bottles ≠ boxes.
  if (fromGroup === "count" || toGroup === "count") return normalizedFrom === normalizedTo;
  return fromGroup === toGroup;
}

/** Converts a quantity to its dimension's base unit: g, ml, or the original count unit. */
export function toBaseAmount(quantity: string | number, unit: string): number {
  const value = typeof quantity === "number" ? quantity : parseFloat(quantity);
  if (!Number.isFinite(value)) return 0;
  const info = UNIT_INFO[normalizeUnit(unit)];
  return info ? value * info.toBase : value;
}

export function fromBaseAmount(baseAmount: number, targetUnit: string): number {
  const info = UNIT_INFO[normalizeUnit(targetUnit)];
  return info ? baseAmount / info.toBase : baseAmount;
}

export function allocationUnitsFor(packUnit: string): string[] {
  const group = unitGroup(packUnit);
  if (group === "mass") return ["kg", "g", "lbs", "oz"];
  if (group === "volume") return ["liters", "ml"];
  return [normalizeUnit(packUnit) || "pcs"];
}
