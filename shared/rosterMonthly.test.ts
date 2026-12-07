import { describe, expect, it } from "vitest";
import {
  availableShiftOptions,
  inferFixedShift,
  monthWeeks,
  resolveScheduleSelection,
  shiftSnapshot,
  validateCalendarDate,
} from "./rosterMonthly";

const wildcard = {
  id: 1,
  scheduledFor: "2026-12-06",
  fixedShift: "sunday_duty",
  designation: null,
  timeIn: "10:00",
  timeOut: "20:00",
};
const exact = {
  ...wildcard,
  id: 2,
  designation: "cook",
  timeIn: "11:00",
  timeOut: "21:00",
};

describe("calendar-month roster helpers", () => {
  it.each([
    "2026-02-30",
    "2026-04-31",
    "2026-13-01",
    "2026-00-01",
    "2026-12-00",
    "2026-1-01",
    "not-a-date",
  ])("rejects invalid calendar date %s", date => {
    expect(() => validateCalendarDate(date)).toThrow();
    expect(() => availableShiftOptions(date)).toThrow();
  });
  it("accepts leap days only in leap years", () => {
    expect(validateCalendarDate("2028-02-29")).toBe("2028-02-29");
    expect(() => validateCalendarDate("2026-02-29")).toThrow();
  });
  it("clips December 2026 into Monday–Sunday weeks with all 31 dates once", () => {
    const weeks = monthWeeks("2026-12-01", "2026-12-31");
    expect(weeks.map(week => week.weekStart)).toEqual([
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
      "2026-12-21",
      "2026-12-28",
    ]);
    expect(weeks[0].dates).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(weeks.at(-1)!.dates).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
    ]);
    expect(new Set(weeks.flatMap(week => week.dates)).size).toBe(31);
    expect(() => monthWeeks("2026-12-31", "2027-01-01")).toThrow();
  });
  it("does not require Sunday in weekday selections", () => {
    expect(
      resolveScheduleSelection({
        scheduledFor: "2026-12-01",
        fixedShift: "morning_barista",
      })
    ).toMatchObject({
      timeIn: "07:15",
      kind: "duty",
      specialHoursReviewRequired: false,
    });
  });
  it("offers only Sunday Duty, Day Off and Leave on Sundays", () => {
    expect(
      availableShiftOptions("2026-12-06").map(option => option.value)
    ).toEqual(["sunday_duty", "day_off", "leave"]);
    expect(
      resolveScheduleSelection({
        scheduledFor: "2026-12-06",
        fixedShift: "sunday_duty",
        designation: "cook",
      })
    ).toMatchObject({ timeIn: "12:00", timeOut: "22:30", designation: "cook" });
    expect(() =>
      resolveScheduleSelection({
        scheduledFor: "2026-12-06",
        fixedShift: "morning_barista",
      })
    ).toThrow();
    expect(() =>
      resolveScheduleSelection({
        scheduledFor: "2026-12-01",
        fixedShift: "sunday_duty",
        designation: "cook",
      })
    ).toThrow();
  });
  it("requires Sunday designation and Others detail", () => {
    expect(() =>
      resolveScheduleSelection({
        scheduledFor: "2026-12-06",
        fixedShift: "sunday_duty",
      })
    ).toThrow("designation");
    expect(() =>
      resolveScheduleSelection({
        scheduledFor: "2026-12-06",
        fixedShift: "sunday_duty",
        designation: "others",
      })
    ).toThrow("designation");
    expect(
      resolveScheduleSelection({
        scheduledFor: "2026-12-06",
        fixedShift: "sunday_duty",
        designation: "others",
        otherDesignation: "  Host  ",
      })
    ).toMatchObject({ designation: "others", otherDesignation: "Host" });
  });
  it.each(["2026-12-01", "2026-12-06"])(
    "allows Day Off and Leave on any day %s",
    scheduledFor => {
      for (const fixedShift of ["day_off", "leave"])
        expect(
          resolveScheduleSelection({ scheduledFor, fixedShift })
        ).toMatchObject({
          scheduledFor,
          kind: fixedShift,
          fixedShift,
          designation: fixedShift,
          timeIn: "00:00",
          timeOut: "00:00",
          specialHoursId: null,
        });
    }
  );
  it("uses exact role exceptions before wildcard without duplicate dropdown values", () => {
    const options = availableShiftOptions(
      "2026-12-06",
      [wildcard, exact],
      "cook"
    );
    expect(options[0]).toMatchObject({
      value: "sunday_duty",
      timeIn: "11:00",
      specialHoursId: 2,
    });
    expect(new Set(options.map(option => option.value)).size).toBe(
      options.length
    );
    expect(
      availableShiftOptions("2026-12-06", [wildcard, exact])[0]
    ).toMatchObject({ timeIn: "10:00", specialHoursId: 1 });
    expect(
      resolveScheduleSelection(
        {
          scheduledFor: "2026-12-06",
          fixedShift: "sunday_duty",
          designation: "cook",
        },
        [wildcard, exact]
      )
    ).toMatchObject({ timeOut: "21:00", specialHoursId: 2 });
  });
  it("ignores exceptions for other dates and codes", () => {
    expect(availableShiftOptions("2026-12-13", [wildcard])[0]).toMatchObject({
      timeOut: "22:30",
      specialHoursId: null,
    });
    const rule = {
      ...wildcard,
      scheduledFor: "2026-12-01",
      fixedShift: "morning_barista",
    };
    const options = availableShiftOptions("2026-12-01", [rule]);
    expect(
      options.find(option => option.value === "morning_barista")
    ).toMatchObject({ timeIn: "10:00", specialHoursId: 1 });
    expect(
      options.find(option => option.value === "night_barista")
    ).toMatchObject({ timeIn: "16:30", specialHoursId: null });
  });
  it("infers historical templates but not arbitrary manager shifts", () => {
    expect(
      inferFixedShift({
        scheduledFor: "2026-12-01",
        timeIn: "07:15",
        timeOut: "16:30",
        designation: "barista",
      })
    ).toBe("morning_barista");
    expect(
      inferFixedShift({
        scheduledFor: "2026-12-06",
        timeIn: "12:00",
        timeOut: "21:30",
        designation: "cook",
      })
    ).toBe("sunday_duty");
    expect(
      inferFixedShift({
        scheduledFor: "2026-12-01",
        timeIn: "09:00",
        timeOut: "17:00",
        designation: "barista",
      })
    ).toBeNull();
  });
  it("snapshots relevant values only, ignoring joined names and timestamps", () => {
    const base = {
      id: 1,
      scheduledFor: "2026-12-01",
      timeIn: "07:15",
      timeOut: "16:30",
      designation: "barista",
    };
    const volatile = { ...base, staffName: "Renamed", updatedAt: new Date() };
    expect(shiftSnapshot(base)).toEqual(shiftSnapshot(volatile));
    expect(shiftSnapshot(base)).not.toEqual(
      shiftSnapshot({ ...base, specialHoursReviewRequired: true })
    );
  });
});
