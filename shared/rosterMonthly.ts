import {
  dateKey,
  designationLabel,
  isDesignation,
  ROSTER_FIXED_SHIFTS,
  validateShiftTimes,
} from "./rosterRules";

export type ScheduleSelection = {
  scheduledFor: string;
  fixedShift: string;
  designation?: string;
  otherDesignation?: string;
};

export type RosterEntryKind = "duty" | "day_off" | "leave";
export type SpecialHoursRecord = {
  id: number;
  scheduledFor: string | Date;
  fixedShift: string;
  designation?: string | null;
  timeIn: string;
  timeOut: string;
};
export type ScheduleOption = {
  value: string;
  label: string;
  timeIn: string;
  timeOut: string;
  designation?: string;
  kind: RosterEntryKind;
  specialHoursId: number | null;
};
export type ResolvedScheduleSelection = {
  scheduledFor: string;
  kind: RosterEntryKind;
  fixedShift: string;
  timeIn: string;
  timeOut: string;
  designation: string;
  otherDesignation: string | null;
  specialHoursId: number | null;
  specialHoursReviewRequired: false;
  label: string;
};

/** Round-trip validation rejects calendar rollover such as February 30. */
export function validateCalendarDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("Date must use YYYY-MM-DD format.");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error("Choose a valid calendar date.");
  }
  return value;
}

export function mondayOfWeek(value: string): string {
  validateCalendarDate(value);
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export function monthWeeks(
  startDate: string,
  endDate: string
): Array<{ weekStart: string; dates: string[] }> {
  validateCalendarDate(startDate);
  validateCalendarDate(endDate);
  if (startDate > endDate || startDate.slice(0, 7) !== endDate.slice(0, 7)) {
    throw new Error("Choose a date range inside one calendar month.");
  }
  const weeks: Array<{ weekStart: string; dates: string[] }> = [];
  const cursor = new Date(`${startDate}T00:00:00.000Z`);
  while (cursor.toISOString().slice(0, 10) <= endDate) {
    const date = cursor.toISOString().slice(0, 10);
    const weekStart = mondayOfWeek(date);
    if (weeks.at(-1)?.weekStart !== weekStart)
      weeks.push({ weekStart, dates: [] });
    weeks.at(-1)!.dates.push(date);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return weeks;
}

export function specialHoursFor(
  date: string,
  fixedShift: string,
  designation: string,
  specialHours: SpecialHoursRecord[]
): SpecialHoursRecord | undefined {
  const matching = specialHours.filter(
    rule =>
      dateKey(rule.scheduledFor) === date && rule.fixedShift === fixedShift
  );
  return (
    matching.find(rule => rule.designation === designation) ??
    matching.find(rule => !rule.designation)
  );
}

/** One unambiguous value per code. Sunday designation is selected separately. */
export function availableShiftOptions(
  date: string,
  specialHours: SpecialHoursRecord[] = [],
  designation = "barista"
): ScheduleOption[] {
  validateCalendarDate(date);
  const sunday = new Date(`${date}T00:00:00.000Z`).getUTCDay() === 0;
  const templates = sunday
    ? [
        {
          code: "sunday_duty",
          label: "Sunday Duty",
          timeIn: "12:00",
          timeOut: "22:30",
          designation,
        },
      ]
    : ROSTER_FIXED_SHIFTS;
  const duty: ScheduleOption[] = templates.map(template => {
    const special = specialHoursFor(
      date,
      template.code,
      template.designation,
      specialHours
    );
    const timeIn = special?.timeIn ?? template.timeIn;
    const timeOut = special?.timeOut ?? template.timeOut;
    return {
      value: template.code,
      label: `${template.label} · ${timeIn}–${timeOut}${special ? " (special hours)" : ""}`,
      timeIn,
      timeOut,
      designation: template.designation,
      kind: "duty",
      specialHoursId: special?.id ?? null,
    };
  });
  return [
    ...duty,
    {
      value: "day_off",
      label: "Day Off",
      timeIn: "00:00",
      timeOut: "00:00",
      designation: "day_off",
      kind: "day_off",
      specialHoursId: null,
    },
    {
      value: "leave",
      label: "Leave",
      timeIn: "00:00",
      timeOut: "00:00",
      designation: "leave",
      kind: "leave",
      specialHoursId: null,
    },
  ];
}

export function resolveScheduleSelection(
  selection: ScheduleSelection,
  specialHours: SpecialHoursRecord[] = []
): ResolvedScheduleSelection {
  validateCalendarDate(selection.scheduledFor);
  if (selection.fixedShift === "sunday_duty") {
    if (!selection.designation || !isDesignation(selection.designation))
      throw new Error("Choose your designation for Sunday Duty.");
    if (
      selection.designation === "others" &&
      !selection.otherDesignation?.trim()
    )
      throw new Error("Enter the designation when selecting Others.");
  }
  const option = availableShiftOptions(
    selection.scheduledFor,
    specialHours,
    selection.designation
  ).find(entry => entry.value === selection.fixedShift);
  if (!option)
    throw new Error(
      "Choose a valid fixed shift for this day; Sundays use Sunday Duty, Day Off, or Leave."
    );
  if (option.kind === "duty") validateShiftTimes(option.timeIn, option.timeOut);
  const designation = option.designation!;
  const otherDesignation =
    option.kind === "duty" && designation === "others"
      ? selection.otherDesignation?.trim() || null
      : null;
  return {
    scheduledFor: selection.scheduledFor,
    kind: option.kind,
    fixedShift: option.value,
    timeIn: option.timeIn,
    timeOut: option.timeOut,
    designation,
    otherDesignation,
    specialHoursId: option.specialHoursId,
    specialHoursReviewRequired: false,
    label:
      option.value === "sunday_duty"
        ? `${option.label} · ${designationLabel(designation, otherDesignation)}`
        : option.label,
  };
}

/** Infer templates on pre-monthly rows without converting arbitrary manager hours. */
export function inferFixedShift(
  shift: {
    scheduledFor: string | Date;
    timeIn: string;
    timeOut: string;
    designation: string;
    kind?: string;
    fixedShift?: string | null;
  },
  specialHours: SpecialHoursRecord[] = []
): string | null {
  if (shift.fixedShift) return shift.fixedShift;
  if (shift.kind === "day_off" || shift.designation === "day_off")
    return "day_off";
  if (shift.kind === "leave" || shift.designation === "leave") return "leave";
  const date = dateKey(shift.scheduledFor);
  const option = availableShiftOptions(
    date,
    specialHours,
    shift.designation
  ).find(
    entry =>
      entry.kind === "duty" &&
      entry.designation === shift.designation &&
      entry.timeIn === shift.timeIn &&
      entry.timeOut === shift.timeOut
  );
  if (option) return option.value;
  // Historical Sunday duty used 21:30 before the calendar-month policy.
  if (
    new Date(`${date}T00:00:00Z`).getUTCDay() === 0 &&
    shift.timeIn === "12:00" &&
    ["21:30", "22:30"].includes(shift.timeOut)
  )
    return "sunday_duty";
  const regular = ROSTER_FIXED_SHIFTS.find(
    template =>
      template.designation === shift.designation &&
      template.timeIn === shift.timeIn &&
      template.timeOut === shift.timeOut
  );
  return new Date(`${date}T00:00:00Z`).getUTCDay() === 0
    ? null
    : (regular?.code ?? null);
}

export function shiftSnapshot(shift: {
  id?: number;
  rosterPeriodId?: number;
  staffUserId?: number;
  scheduledFor: string | Date;
  kind?: string;
  fixedShift?: string | null;
  timeIn: string;
  timeOut: string;
  designation: string;
  otherDesignation?: string | null;
  specialHoursId?: number | null;
  specialHoursReviewRequired?: boolean;
  status?: string;
}) {
  return {
    id: shift.id ?? null,
    rosterPeriodId: shift.rosterPeriodId ?? null,
    staffUserId: shift.staffUserId ?? null,
    scheduledFor: dateKey(shift.scheduledFor),
    kind: shift.kind ?? "duty",
    fixedShift: shift.fixedShift ?? null,
    timeIn: shift.timeIn,
    timeOut: shift.timeOut,
    designation: shift.designation,
    otherDesignation: shift.otherDesignation ?? null,
    specialHoursId: shift.specialHoursId ?? null,
    specialHoursReviewRequired: Boolean(shift.specialHoursReviewRequired),
    status: shift.status ?? "pending",
  };
}

// ─── Stale-write protection ──────────────────────────────────────────────────
type RevisionShift = {
  id: number;
  status: string;
  kind?: string | null;
  fixedShift?: string | null;
  timeIn: string;
  timeOut: string;
  designation: string;
  otherDesignation?: string | null;
  specialHoursReviewRequired?: boolean | number | null;
  updatedAt?: string | Date | null;
};

function fnv1a(text: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function timeValue(value: string | Date | null | undefined) {
  if (!value) return 0;
  const time = (value instanceof Date ? value : new Date(value)).getTime();
  return Number.isFinite(time) ? time : 0;
}

/**
 * A short fingerprint of a person's saved, non-rejected entries for one date.
 * The editor sends the fingerprint it saw; the server refuses the whole batch
 * if the date changed since (another person or device saved first).
 * "none" means there was no pending/approved entry for that date.
 */
export function dateRevision(shiftsForPersonAndDate: RevisionShift[]): string {
  const active = shiftsForPersonAndDate
    .filter(shift => shift.status !== "rejected")
    .sort((a, b) => a.id - b.id);
  if (active.length === 0) return "none";
  return fnv1a(
    JSON.stringify(
      active.map(shift => [
        shift.id,
        shift.status,
        shift.kind ?? "duty",
        shift.fixedShift ?? null,
        shift.timeIn,
        shift.timeOut,
        shift.designation,
        shift.otherDesignation ?? null,
        Boolean(shift.specialHoursReviewRequired),
        timeValue(shift.updatedAt),
      ])
    )
  );
}

// ─── Per-date completeness (personal schedule, not staffing coverage) ────────
export type DayState =
  | "unfilled"
  | "draft"
  | "invalid_draft"
  | "pending"
  | "approved"
  | "special_review"
  | "rejected";

export const DAY_STATE_LABEL: Record<DayState, string> = {
  unfilled: "Unfilled",
  draft: "Draft — not submitted",
  invalid_draft: "Fix this choice",
  pending: "Awaiting approval",
  approved: "Approved",
  special_review: "Needs special-hours review",
  rejected: "Rejected — resubmit",
};

/** True when this local choice would pass the same checks the server runs. */
export function draftIsValid(selection: ScheduleSelection | undefined, specialHours: SpecialHoursRecord[] = []) {
  if (!selection?.fixedShift) return false;
  try {
    resolveScheduleSelection(selection, specialHours);
    return true;
  } catch {
    return false;
  }
}

/**
 * State of one date for one person. Uses saved records plus explicit local
 * drafts only — never whether a dropdown happens to show a value.
 */
export function dayState(
  savedForDate: Array<{ status: string; specialHoursReviewRequired?: boolean | number | null }>,
  draft: ScheduleSelection | undefined,
  specialHours: SpecialHoursRecord[] = []
): DayState {
  const active = savedForDate.filter(shift => shift.status !== "rejected");
  // Approved and flagged entries are protected; a draft never hides them.
  if (active.some(shift => shift.specialHoursReviewRequired)) return "special_review";
  if (active.some(shift => shift.status === "approved")) return "approved";
  if (draft && draft.fixedShift) return draftIsValid(draft, specialHours) ? "draft" : "invalid_draft";
  if (active.some(shift => shift.status === "pending")) return "pending";
  if (savedForDate.some(shift => shift.status === "rejected")) return "rejected";
  return "unfilled";
}

/** Dates where a draft may be placed without touching a protected entry. */
export function dateIsProtected(state: DayState) {
  return state === "approved" || state === "special_review";
}
