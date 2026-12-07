import { describe, expect, it } from "vitest";
import {
  buildCoverageWarnings,
  fixedRosterShiftDetails,
  findPersonalShiftConflicts,
  isFixedRosterShiftValues,
  resolveFixedRosterShiftSelections,
  schedulePeriodIsCalendarMonth,
  userCanSubmitRoster,
  validateRosterPeriod,
  validateShiftTimes,
  visibleRosterShifts,
} from "../shared/rosterRules";

describe("staff roster scheduling rules", () => {
  it("requires a calendar-month roster period without adding a staff deadline", () => {
    expect(schedulePeriodIsCalendarMonth("2026-10-01", "2026-10-31")).toBe(true);
    expect(schedulePeriodIsCalendarMonth("2026-10-01", "2026-10-30")).toBe(false);
    expect(() => validateRosterPeriod("2026-10-01", "2026-10-31")).not.toThrow();
    expect(() => validateRosterPeriod("2026-10-01", "2026-10-30")).toThrow("one full calendar month");
    expect(userCanSubmitRoster("open")).toBe(true);
    expect(userCanSubmitRoster("finalized")).toBe(false);
  });

  it("resolves fixed schedule choices and reserves Sunday hours for Sunday Duty", () => {
    expect(fixedRosterShiftDetails({ scheduledFor: "2026-10-05", fixedShift: "morning_barista" })).toMatchObject({ designation: "barista", timeIn: "07:15", timeOut: "16:30" });
    expect(fixedRosterShiftDetails({ scheduledFor: "2026-10-04", fixedShift: "sunday_duty", designation: "cook" })).toMatchObject({ designation: "cook", timeIn: "12:00", timeOut: "22:30" });
    expect(() => fixedRosterShiftDetails({ scheduledFor: "2026-10-05", fixedShift: "sunday_duty", designation: "cook" })).toThrow("only be selected for a Sunday");
    expect(() => resolveFixedRosterShiftSelections([{ scheduledFor: "2026-10-05", fixedShift: "morning_barista" }, { scheduledFor: "2026-10-05", fixedShift: "day_cook" }])).toThrow("one shift per date");
    expect(isFixedRosterShiftValues({ scheduledFor: "2026-10-05", timeIn: "07:15", timeOut: "16:30", designation: "barista" })).toBe(true);
    expect(isFixedRosterShiftValues({ scheduledFor: "2026-10-05", timeIn: "08:00", timeOut: "17:00", designation: "barista" })).toBe(false);
  });

  it("detects a staff member's overlapping shifts but not adjacent shifts", () => {
    const conflicts = findPersonalShiftConflicts([
      { id: 1, staffUserId: 8, scheduledFor: "2026-10-03", timeIn: "08:00", timeOut: "12:00", designation: "barista", status: "pending" },
      { id: 2, staffUserId: 8, scheduledFor: "2026-10-03", timeIn: "11:30", timeOut: "16:00", designation: "cashier", status: "pending" },
      { id: 3, staffUserId: 9, scheduledFor: "2026-10-03", timeIn: "11:30", timeOut: "16:00", designation: "cook", status: "pending" },
      { id: 4, staffUserId: 8, scheduledFor: "2026-10-04", timeIn: "12:00", timeOut: "16:00", designation: "barista", status: "pending" },
    ]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ shiftId: 1, conflictingShiftId: 2, staffUserId: 8 });
  });

  it("flags designation coverage outside the manager thresholds", () => {
    const warnings = buildCoverageWarnings([
      { staffUserId: 1, scheduledFor: "2026-10-05", timeIn: "08:00", timeOut: "12:00", designation: "barista", status: "approved" },
      { staffUserId: 2, scheduledFor: "2026-10-05", timeIn: "08:00", timeOut: "12:00", designation: "barista", status: "approved" },
      { staffUserId: 3, scheduledFor: "2026-10-05", timeIn: "08:00", timeOut: "12:00", designation: "barista", status: "approved" },
      { staffUserId: 4, scheduledFor: "2026-10-05", timeIn: "09:00", timeOut: "12:00", designation: "cook", status: "approved" },
    ], [
      { designation: "barista", minimumStaff: 1, maximumStaff: 2 },
      { designation: "cook", minimumStaff: 2, maximumStaff: 3 },
    ]);
    expect(warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ designation: "barista", kind: "overstaffed", assignedCount: 3 }),
      expect.objectContaining({ designation: "cook", kind: "understaffed", assignedCount: 1 }),
    ]));
  });

  it("rejects invalid or overnight time pairs", () => {
    expect(validateShiftTimes("08:00", "17:00").durationMinutes).toBe(540);
    expect(() => validateShiftTimes("17:00", "08:00")).toThrow("later than time in");
    expect(() => validateShiftTimes("9am", "17:00")).toThrow("HH:MM");
  });

  it("keeps rejected shifts in history but excludes them from the shared visual roster", () => {
    const shifts = [
      { id: 1, staffUserId: 1, scheduledFor: "2026-10-03", timeIn: "08:00", timeOut: "17:00", designation: "barista", status: "approved" as const },
      { id: 2, staffUserId: 2, scheduledFor: "2026-10-03", timeIn: "08:00", timeOut: "17:00", designation: "cashier", status: "rejected" as const },
    ];
    expect(visibleRosterShifts(shifts).map((shift) => shift.id)).toEqual([1]);
  });
});
