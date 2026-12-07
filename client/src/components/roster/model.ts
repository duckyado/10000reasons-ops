import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../server/routers";
import {
  dateKey,
  designationLabel,
  isDesignation,
  rosterDayRange,
  rosterDateLabel,
} from "@shared/rosterRules";
import {
  mondayOfWeek,
  monthWeeks,
  inferFixedShift,
  type ScheduleSelection,
  type SpecialHoursRecord,
} from "@shared/rosterMonthly";

type Outputs = inferRouterOutputs<AppRouter>["roster"];
export type RosterDetail = Outputs["detail"];
export type RosterPeriod = RosterDetail["period"];
export type RosterShift = RosterDetail["shifts"][number];
export type ChangeRequest = RosterDetail["changeRequests"][number];
export type SpecialHours = RosterDetail["specialHours"][number];
export type RosterStaff = Outputs["listStaff"][number];

export const STATUS_STYLE = {
  pending: "bg-amber-100 text-amber-900 border-amber-200",
  approved: "bg-emerald-100 text-emerald-900 border-emerald-200",
  rejected: "bg-red-100 text-red-900 border-red-200",
  cancelled: "bg-muted text-muted-foreground",
};
export const STATUS_LABEL = {
  pending: "Awaiting approval",
  approved: "Approved",
  rejected: "Needs changes",
  cancelled: "Cancelled",
};
export const POSITION_STYLE: Record<string, string> = {
  barista: "bg-sky-50 text-sky-800 border-sky-200",
  utility: "bg-violet-50 text-violet-800 border-violet-200",
  cook: "bg-orange-50 text-orange-800 border-orange-200",
  cashier: "bg-rose-50 text-rose-800 border-rose-200",
  others: "bg-slate-100 text-slate-800 border-slate-200",
};
export const NEUTRAL_STYLE = "bg-slate-50 text-slate-700 border-slate-200";
export function entryKind(shift: Pick<RosterShift, "kind" | "designation">) {
  return shift.kind === "day_off" || shift.designation === "day_off"
    ? "day_off"
    : shift.kind === "leave" || shift.designation === "leave"
      ? "leave"
      : "duty";
}
export function entryLabel(
  shift: Pick<
    RosterShift,
    "kind" | "designation" | "otherDesignation" | "timeIn" | "timeOut"
  >
) {
  const kind = entryKind(shift);
  return kind === "day_off"
    ? "Day Off"
    : kind === "leave"
      ? "Leave (schedule only)"
      : `${designationLabel(shift.designation, shift.otherDesignation)} · ${shift.timeIn}–${shift.timeOut}`;
}
export function rosterWeeks(
  period: Pick<RosterPeriod, "startDate" | "endDate">
) {
  const start = dateKey(period.startDate),
    end = dateKey(period.endDate);
  if (start.slice(0, 7) === end.slice(0, 7)) return monthWeeks(start, end);
  // Historical 15-day archives can cross month boundaries; retain their exact dates.
  const result: Array<{ weekStart: string; dates: string[] }> = [];
  for (const date of rosterDayRange(start, end)) {
    const weekStart = mondayOfWeek(date);
    if (result.at(-1)?.weekStart !== weekStart)
      result.push({ weekStart, dates: [] });
    result.at(-1)!.dates.push(date);
  }
  return result;
}
export function weekLabel(week: { dates: string[] }) {
  return `${rosterDateLabel(week.dates[0])} – ${rosterDateLabel(week.dates.at(-1)!)}`;
}
export function selectionFromShift(
  shift: RosterShift,
  specialHours: SpecialHoursRecord[]
): ScheduleSelection {
  return {
    scheduledFor: dateKey(shift.scheduledFor),
    fixedShift: inferFixedShift(shift, specialHours) ?? "",
    designation: isDesignation(shift.designation)
      ? shift.designation
      : "barista",
    otherDesignation: shift.otherDesignation ?? undefined,
  };
}
export function snapshotLabel(json: string): string {
  try {
    const value: unknown = JSON.parse(json);
    if (!value || typeof value !== "object") return "Snapshot unavailable";
    const row = value as Record<string, unknown>;
    const date =
      typeof row.scheduledFor === "string" ? row.scheduledFor.slice(0, 10) : "";
    if (row.kind === "day_off" || row.fixedShift === "day_off")
      return `${date} · Day Off`;
    if (row.kind === "leave" || row.fixedShift === "leave")
      return `${date} · Leave (schedule only)`;
    return `${date} · ${typeof row.designation === "string" ? designationLabel(row.designation, typeof row.otherDesignation === "string" ? row.otherDesignation : undefined) : "Duty"} · ${String(row.timeIn ?? "")}–${String(row.timeOut ?? "")}`;
  } catch {
    return "Snapshot unavailable";
  }
}

export const selectClass =
  "flex min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-75";
