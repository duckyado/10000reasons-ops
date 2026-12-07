import { describe, expect, it } from "vitest";
import { dateRevision, dayState, monthWeeks, type DayState, type ScheduleSelection } from "./rosterMonthly";
import { emptyTemplate, planWeeklyPattern, templateFromWeek, weekdayIndex } from "./rosterPattern";

function monthDates(start: string, end: string) {
  return monthWeeks(start, end).flatMap(week => week.dates);
}

describe("calendar months and weekday mapping", () => {
  it.each([
    ["2026-02-01", "2026-02-28", 28],
    ["2028-02-01", "2028-02-29", 29],
    ["2026-11-01", "2026-11-30", 30],
    ["2026-12-01", "2026-12-31", 31],
  ])("%s → %s has %i dates with correct partial first/last weeks", (start, end, length) => {
    const weeks = monthWeeks(start, end);
    const dates = weeks.flatMap(week => week.dates);
    expect(dates).toHaveLength(length);
    expect(dates[0]).toBe(start);
    expect(dates.at(-1)).toBe(end);
    expect(weeks.every(week => weekdayIndex(week.weekStart) === 0)).toBe(true);
  });

  it("maps weekdays in UTC regardless of the computer's timezone", () => {
    expect(weekdayIndex("2026-12-01")).toBe(1); // Tuesday
    expect(weekdayIndex("2026-12-06")).toBe(6); // Sunday
    expect(weekdayIndex("2026-12-07")).toBe(0); // Monday
    expect(weekdayIndex("2027-01-31")).toBe(6);
  });
});

describe("repeat weekly pattern planner", () => {
  const dec = monthDates("2026-12-01", "2026-12-31");
  const template = emptyTemplate();
  template[0] = { fixedShift: "morning_barista" }; // Mondays
  template[2] = { fixedShift: "day_off" }; // Wednesdays
  template[6] = { fixedShift: "sunday_duty", designation: "cook" }; // Sundays

  it("fills only matching weekdays inside the month and leaves blank weekdays alone", () => {
    const plan = planWeeklyPattern({ monthDates: dec, template, mode: "fill", stateFor: () => "unfilled", currentChoice: () => undefined });
    const mondays = ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"];
    const wednesdays = ["2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"];
    const sundays = ["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"];
    expect(plan.fill.map(item => item.date).sort()).toEqual([...mondays, ...wednesdays, ...sundays].sort());
    expect(plan.fill.some(item => item.date === "2026-12-01")).toBe(false); // Tuesday blank
    expect(plan.fill.find(item => item.date === "2026-12-06")?.label).toContain("Cook");
  });

  it("never touches approved or special-review dates and keeps editable choices in fill-only mode", () => {
    const states: Record<string, DayState> = {
      "2026-12-07": "approved",
      "2026-12-14": "special_review",
      "2026-12-21": "pending",
      "2026-12-28": "draft",
      "2026-12-02": "rejected",
    };
    const plan = planWeeklyPattern({
      monthDates: dec,
      template,
      mode: "fill",
      stateFor: date => states[date] ?? "unfilled",
      currentChoice: date => (states[date] === "pending" || states[date] === "draft" ? { scheduledFor: date, fixedShift: "utility" } : undefined),
    });
    expect(plan.protectedSkipped.map(item => item.date)).toEqual(["2026-12-07", "2026-12-14"]);
    expect(plan.keptEditable.map(item => item.date)).toEqual(["2026-12-21", "2026-12-28"]);
    expect(plan.replace).toEqual([]);
    expect(plan.fill.map(item => item.date)).toContain("2026-12-02"); // rejected-only counts as unfilled
  });

  it("replaces editable choices only in confirmed replace mode, still skipping protected dates", () => {
    const plan = planWeeklyPattern({
      monthDates: dec,
      template,
      mode: "replace",
      stateFor: date => (date === "2026-12-07" ? "approved" : date === "2026-12-21" ? "pending" : "unfilled"),
      currentChoice: date => (date === "2026-12-21" ? { scheduledFor: date, fixedShift: "utility" } : undefined),
    });
    expect(plan.replace.map(item => item.date)).toEqual(["2026-12-21"]);
    expect(plan.protectedSkipped.map(item => item.date)).toEqual(["2026-12-07"]);
  });

  it("reports an identical existing choice as unchanged", () => {
    const plan = planWeeklyPattern({
      monthDates: dec,
      template,
      mode: "replace",
      stateFor: date => (date === "2026-12-14" ? "pending" : "unfilled"),
      currentChoice: date => (date === "2026-12-14" ? { scheduledFor: date, fixedShift: "morning_barista" } : undefined),
    });
    expect(plan.unchanged).toEqual(["2026-12-14"]);
  });

  it("resolves each date against its own special hours instead of copying hours", () => {
    const specialHours = [{ id: 11, scheduledFor: "2026-12-14", fixedShift: "morning_barista", designation: null, timeIn: "09:00", timeOut: "16:30" }];
    const plan = planWeeklyPattern({ monthDates: dec, template, mode: "fill", stateFor: () => "unfilled", currentChoice: () => undefined, specialHours });
    expect(plan.fill.find(item => item.date === "2026-12-14")?.label).toContain("09:00");
    expect(plan.fill.find(item => item.date === "2026-12-07")?.label).toContain("07:15");
    // The choice itself never carries a special-hours id or clock times.
    expect(plan.fill.every(item => !("timeIn" in item.selection) && !("specialHoursId" in item.selection))).toBe(true);
  });

  it("flags invalid template choices as problems (Sunday Others without a description)", () => {
    const bad = emptyTemplate();
    bad[6] = { fixedShift: "sunday_duty", designation: "others", otherDesignation: "  " };
    const plan = planWeeklyPattern({ monthDates: dec, template: bad, mode: "fill", stateFor: () => "unfilled", currentChoice: () => undefined });
    expect(plan.fill).toEqual([]);
    expect(plan.problems.map(problem => problem.date)).toEqual(["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"]);
  });

  it("works for February in a leap year and rejects cross-month date lists", () => {
    const feb = monthDates("2028-02-01", "2028-02-29");
    const plan = planWeeklyPattern({ monthDates: feb, template, mode: "fill", stateFor: () => "unfilled", currentChoice: () => undefined });
    expect(plan.fill.filter(item => weekdayIndex(item.date) === 0).map(item => item.date)).toEqual(["2028-02-07", "2028-02-14", "2028-02-21", "2028-02-28"]);
    expect(() => planWeeklyPattern({ monthDates: ["2026-12-31", "2027-01-01"], template, mode: "fill", stateFor: () => "unfilled", currentChoice: () => undefined })).toThrow();
  });
});

describe("loading a source week", () => {
  it("keeps weekdays missing from a partial first week unspecified", () => {
    // December 2026 week 1 is Tue 1 – Sun 6: Monday must stay blank.
    const week1 = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
    const choices: Record<string, ScheduleSelection> = {
      "2026-12-01": { scheduledFor: "2026-12-01", fixedShift: "night_cook" },
      "2026-12-06": { scheduledFor: "2026-12-06", fixedShift: "sunday_duty", designation: "barista" },
    };
    const template = templateFromWeek(week1, date => choices[date]);
    expect(template[0]).toBeNull();
    expect(template[1]).toEqual({ fixedShift: "night_cook", designation: undefined, otherDesignation: undefined });
    expect(template[2]).toBeNull(); // unfilled Wednesday stays unspecified
    expect(template[6]).toMatchObject({ fixedShift: "sunday_duty", designation: "barista" });
  });
});

describe("per-date completeness state", () => {
  const sunday = "2026-12-06";
  it.each([
    ["unfilled", [], undefined],
    ["draft", [], { scheduledFor: sunday, fixedShift: "day_off" }],
    ["invalid_draft", [], { scheduledFor: sunday, fixedShift: "morning_barista" }],
    ["pending", [{ status: "pending" }], undefined],
    ["approved", [{ status: "approved" }], { scheduledFor: sunday, fixedShift: "day_off" }],
    ["special_review", [{ status: "pending", specialHoursReviewRequired: true }], undefined],
    ["rejected", [{ status: "rejected" }], undefined],
    ["draft", [{ status: "rejected" }], { scheduledFor: sunday, fixedShift: "leave" }],
  ] as const)("is %s", (expected, saved, draft) => {
    expect(dayState(saved as never, draft as never)).toBe(expected);
  });

  it("revision ignores rejected rows and changes when a saved row changes", () => {
    const base = { id: 1, status: "pending", timeIn: "07:15", timeOut: "16:30", designation: "barista", updatedAt: new Date("2026-12-07T01:00:00Z") };
    expect(dateRevision([])).toBe("none");
    expect(dateRevision([{ ...base, status: "rejected" }])).toBe("none");
    expect(dateRevision([base])).not.toBe(dateRevision([{ ...base, updatedAt: new Date("2026-12-07T01:00:01Z") }]));
    expect(dateRevision([base])).toBe(dateRevision([{ ...base, updatedAt: "2026-12-07T01:00:00.000Z" as never }]));
  });
});
