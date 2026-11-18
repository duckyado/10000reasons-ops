export type TimeAdjustmentType = "overtime" | "undertime" | "early_in" | "early_out";

export function calculateTimeDifferenceHours(timeIn?: string, timeOut?: string): number | null {
  if (!timeIn || !timeOut || !/^\d{2}:\d{2}$/.test(timeIn) || !/^\d{2}:\d{2}$/.test(timeOut)) return null;
  const [inHour, inMinute] = timeIn.split(":").map(Number);
  const [outHour, outMinute] = timeOut.split(":").map(Number);
  const start = inHour * 60 + inMinute;
  let end = outHour * 60 + outMinute;
  if (end < start) end += 24 * 60;
  const minutes = end - start;
  return minutes > 0 ? Number((minutes / 60).toFixed(2)) : null;
}

export function resolveAdjustmentHours(type: TimeAdjustmentType, timeIn?: string, timeOut?: string, manualHours?: string): string | null {
  const calculated = calculateTimeDifferenceHours(timeIn, timeOut);
  if (calculated !== null) return calculated.toFixed(2);
  const manual = Number(manualHours);
  return Number.isFinite(manual) && manual > 0 ? manual.toFixed(2) : null;
}
