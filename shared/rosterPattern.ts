import {
  dateIsProtected,
  resolveScheduleSelection,
  validateCalendarDate,
  type DayState,
  type ScheduleSelection,
  type SpecialHoursRecord,
} from "./rosterMonthly";
import { ROSTER_FIXED_SHIFTS, SUNDAY_DUTY_SHIFT, designationLabel } from "./rosterRules";

/** Monday = 0 … Sunday = 6, computed in UTC so no timezone can shift a date. */
export const PATTERN_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

export function weekdayIndex(date: string) {
  validateCalendarDate(date);
  return (new Date(`${date}T00:00:00.000Z`).getUTCDay() + 6) % 7;
}

/** The choice (intent) for a weekday — never resolved clock times. */
export type PatternChoice = {
  fixedShift: string;
  designation?: string;
  otherDesignation?: string;
};
/** Seven slots, Monday first. null = leave those dates unchanged. */
export type WeekTemplate = Array<PatternChoice | null>;

export const emptyTemplate = (): WeekTemplate => [null, null, null, null, null, null, null];

export function patternChoiceOptions(weekday: number) {
  const nonDuty = [
    { value: "day_off", label: "Day Off" },
    { value: "leave", label: "Leave (schedule only)" },
  ];
  if (weekday === 6) {
    return [{ value: SUNDAY_DUTY_SHIFT.code, label: `${SUNDAY_DUTY_SHIFT.label} · ${SUNDAY_DUTY_SHIFT.timeIn}–${SUNDAY_DUTY_SHIFT.timeOut}` }, ...nonDuty];
  }
  return [
    ...ROSTER_FIXED_SHIFTS.map(shift => ({ value: shift.code, label: `${shift.label} · ${shift.timeIn}–${shift.timeOut}` })),
    ...nonDuty,
  ];
}

export function patternChoiceLabel(choice: PatternChoice | null | undefined) {
  if (!choice?.fixedShift) return "Leave unchanged";
  if (choice.fixedShift === "day_off") return "Day Off";
  if (choice.fixedShift === "leave") return "Leave (schedule only)";
  if (choice.fixedShift === SUNDAY_DUTY_SHIFT.code) {
    return `${SUNDAY_DUTY_SHIFT.label} · ${designationLabel(choice.designation ?? "barista", choice.otherDesignation)}`;
  }
  return ROSTER_FIXED_SHIFTS.find(shift => shift.code === choice.fixedShift)?.label ?? choice.fixedShift;
}

function sameChoice(a: ScheduleSelection | undefined, b: ScheduleSelection) {
  if (!a?.fixedShift) return false;
  if (a.fixedShift !== b.fixedShift) return false;
  if (b.fixedShift !== SUNDAY_DUTY_SHIFT.code) return true;
  return (
    (a.designation ?? "barista") === (b.designation ?? "barista") &&
    (a.otherDesignation ?? "").trim() === (b.otherDesignation ?? "").trim()
  );
}

/**
 * Builds a template from one week. A weekday with no usable choice (missing
 * from a partial week, unfilled, rejected, or a custom/legacy entry without a
 * fixed-shift code) stays null — it is never guessed from another date.
 */
export function templateFromWeek(
  weekDates: string[],
  choiceFor: (date: string) => ScheduleSelection | undefined
): WeekTemplate {
  const template = emptyTemplate();
  for (const date of weekDates) {
    const choice = choiceFor(date);
    if (!choice?.fixedShift) continue;
    template[weekdayIndex(date)] = {
      fixedShift: choice.fixedShift,
      designation: choice.fixedShift === SUNDAY_DUTY_SHIFT.code ? (choice.designation ?? "barista") : undefined,
      otherDesignation:
        choice.fixedShift === SUNDAY_DUTY_SHIFT.code && choice.designation === "others"
          ? choice.otherDesignation
          : undefined,
    };
  }
  return template;
}

export type PatternMode = "fill" | "replace";
export type PlanItem = { date: string; selection: ScheduleSelection; label: string };
export type PatternPlan = {
  /** Unfilled or rejected-only dates that will get a draft. */
  fill: PlanItem[];
  /** Editable drafts / pending entries that will be replaced (replace mode only). */
  replace: Array<PlanItem & { from: DayState }>;
  /** Editable choices kept because fill-only mode is on. */
  keptEditable: Array<{ date: string; state: DayState; proposed: string }>;
  /** Approved or special-review entries — never touched. */
  protectedSkipped: Array<{ date: string; state: DayState }>;
  /** Already the same choice. */
  unchanged: string[];
  /** Template choices that are not valid on that date. */
  problems: Array<{ date: string; message: string }>;
};

/**
 * Maps each weekday's choice onto every matching weekday inside the month and
 * sorts every destination date into what would happen. Each generated choice
 * is checked against its own date's rules (Sunday, special hours).
 */
export function planWeeklyPattern(input: {
  monthDates: string[];
  template: WeekTemplate;
  mode: PatternMode;
  stateFor: (date: string) => DayState;
  currentChoice: (date: string) => ScheduleSelection | undefined;
  specialHours?: SpecialHoursRecord[];
}): PatternPlan {
  const plan: PatternPlan = { fill: [], replace: [], keptEditable: [], protectedSkipped: [], unchanged: [], problems: [] };
  const months = new Set(input.monthDates.map(date => date.slice(0, 7)));
  if (months.size > 1) throw new Error("A weekly pattern applies inside one calendar month.");
  for (const date of [...input.monthDates].sort()) {
    const choice = input.template[weekdayIndex(date)];
    if (!choice?.fixedShift) continue; // blank template value never changes anything
    const selection: ScheduleSelection = {
      scheduledFor: date,
      fixedShift: choice.fixedShift,
      designation: choice.fixedShift === SUNDAY_DUTY_SHIFT.code ? (choice.designation ?? "barista") : undefined,
      otherDesignation: choice.otherDesignation?.trim() || undefined,
    };
    const state = input.stateFor(date);
    if (dateIsProtected(state)) {
      plan.protectedSkipped.push({ date, state });
      continue;
    }
    let label: string;
    try {
      label = resolveScheduleSelection(selection, input.specialHours ?? []).label;
    } catch (error) {
      plan.problems.push({ date, message: error instanceof Error ? error.message : "Not valid on this date" });
      continue;
    }
    if (state === "unfilled" || state === "rejected") {
      plan.fill.push({ date, selection, label });
      continue;
    }
    // pending, draft or invalid_draft — editable, but only replaced on request.
    if (sameChoice(input.currentChoice(date), selection)) {
      plan.unchanged.push(date);
      continue;
    }
    if (input.mode === "replace") plan.replace.push({ date, selection, label, from: state });
    else plan.keptEditable.push({ date, state, proposed: label });
  }
  return plan;
}
