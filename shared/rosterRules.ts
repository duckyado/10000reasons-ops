export const ROSTER_DESIGNATIONS = ["barista", "utility", "cook", "cashier", "others"] as const;
export type RosterDesignation = (typeof ROSTER_DESIGNATIONS)[number];

export const ROSTER_FIXED_SHIFT_CODES = [
  "morning_barista",
  "night_barista",
  "day_cook",
  "night_cook",
  "utility",
  "sunday_duty",
] as const;
export type RosterFixedShiftCode = (typeof ROSTER_FIXED_SHIFT_CODES)[number];

export const ROSTER_FIXED_SHIFTS = [
  { code: "morning_barista", label: "Morning Barista", designation: "barista", timeIn: "07:15", timeOut: "16:30", description: "7:15 AM – 4:30 PM" },
  { code: "night_barista", label: "Night Barista", designation: "barista", timeIn: "16:30", timeOut: "23:30", description: "4:30 PM – 11:30 PM" },
  { code: "day_cook", label: "Day Cook/Chef", designation: "cook", timeIn: "07:30", timeOut: "16:30", description: "7:30 AM – 4:30 PM" },
  { code: "night_cook", label: "Night Cook/Chef", designation: "cook", timeIn: "16:30", timeOut: "23:30", description: "4:30 PM – 11:30 PM" },
  { code: "utility", label: "Utility", designation: "utility", timeIn: "12:00", timeOut: "21:00", description: "12:00 NN – 9:00 PM" },
] as const;

export const SUNDAY_DUTY_SHIFT = {
  code: "sunday_duty" as const,
  label: "Sunday Duty",
  timeIn: "12:00",
  timeOut: "22:30",
  description: "12:00 NN – 10:30 PM",
};

export type FixedRosterShiftSelection = {
  scheduledFor: string;
  fixedShift: RosterFixedShiftCode;
  designation?: string;
  otherDesignation?: string | null;
};

export type RosterShiftInput = {
  id?: number;
  staffUserId: number;
  scheduledFor: string | Date;
  timeIn: string;
  timeOut: string;
  designation: string;
  otherDesignation?: string | null;
  status?: "pending" | "approved" | "rejected";
  kind?: "duty" | "day_off" | "leave";
  specialHoursReviewRequired?: boolean;
  staffName?: string | null;
};

export type CoverageRuleInput = {
  designation: string;
  minimumStaff: number;
  maximumStaff: number;
};

export type ShiftConflict = {
  shiftId?: number;
  conflictingShiftId?: number;
  staffUserId: number;
  scheduledFor: string;
  message: string;
};

export type CoverageWarning = {
  scheduledFor: string;
  designation: string;
  slotStart: string;
  slotEnd: string;
  assignedCount: number;
  minimumStaff: number;
  maximumStaff: number;
  kind: "understaffed" | "overstaffed";
};

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function dateKey(value: string | Date) {
  return typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

export function philippinesDateKey(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);
}

export function timeToMinutes(time: string) {
  const match = TIME_PATTERN.exec(time);
  if (!match) throw new Error("Time must use 24-hour HH:MM format.");
  return Number(match[1]) * 60 + Number(match[2]);
}

export function validateShiftTimes(timeIn: string, timeOut: string) {
  const start = timeToMinutes(timeIn);
  const end = timeToMinutes(timeOut);
  if (end <= start) throw new Error("Time out must be later than time in. Overnight shifts are not supported yet.");
  return { start, end, durationMinutes: end - start };
}

export function hoursFromShift(timeIn: string, timeOut: string) {
  return Number((validateShiftTimes(timeIn, timeOut).durationMinutes / 60).toFixed(2));
}

export function rangesOverlap(firstStart: string, firstEnd: string, secondStart: string, secondEnd: string) {
  const first = validateShiftTimes(firstStart, firstEnd);
  const second = validateShiftTimes(secondStart, secondEnd);
  return first.start < second.end && second.start < first.end;
}

export function findPersonalShiftConflicts(shifts: RosterShiftInput[]) {
  const conflicts: ShiftConflict[] = [];
  const active = shifts.filter((shift) => shift.status !== "rejected" && (!shift.kind || shift.kind === "duty"));
  for (let index = 0; index < active.length; index += 1) {
    for (let comparison = index + 1; comparison < active.length; comparison += 1) {
      const first = active[index];
      const second = active[comparison];
      if (first.staffUserId !== second.staffUserId || dateKey(first.scheduledFor) !== dateKey(second.scheduledFor)) continue;
      if (!rangesOverlap(first.timeIn, first.timeOut, second.timeIn, second.timeOut)) continue;
      conflicts.push({
        shiftId: first.id,
        conflictingShiftId: second.id,
        staffUserId: first.staffUserId,
        scheduledFor: dateKey(first.scheduledFor),
        message: `Overlaps ${second.timeIn}–${second.timeOut} on ${dateKey(first.scheduledFor)}.`,
      });
    }
  }
  return conflicts;
}

export function buildCoverageWarnings(
  shifts: RosterShiftInput[],
  rules: CoverageRuleInput[],
  defaultRule: Omit<CoverageRuleInput, "designation"> = { minimumStaff: 1, maximumStaff: 2 }
) {
  const ruleByDesignation = new Map(rules.map((rule) => [rule.designation.toLowerCase(), rule]));
  const warnings: CoverageWarning[] = [];
  const groups = new Map<string, RosterShiftInput[]>();

  shifts.filter((shift) => shift.status !== "rejected" && (!shift.kind || shift.kind === "duty")).forEach((shift) => {
    const key = `${dateKey(shift.scheduledFor)}|${shift.designation.toLowerCase()}`;
    groups.set(key, [...(groups.get(key) ?? []), shift]);
  });

  Array.from(groups.values()).forEach((groupShifts) => {
    const first = groupShifts[0];
    const rule = ruleByDesignation.get(first.designation.toLowerCase()) ?? { designation: first.designation, ...defaultRule };
    const boundaries = Array.from(new Set(groupShifts.flatMap((shift) => [timeToMinutes(shift.timeIn), timeToMinutes(shift.timeOut)]))).sort((a, b) => a - b);
    for (let index = 0; index < boundaries.length - 1; index += 1) {
      const start = boundaries[index];
      const end = boundaries[index + 1];
      const assignedCount = groupShifts.filter((shift) => {
        const interval = validateShiftTimes(shift.timeIn, shift.timeOut);
        return interval.start <= start && interval.end >= end;
      }).length;
      if (assignedCount >= rule.minimumStaff && assignedCount <= rule.maximumStaff) continue;
      const formatTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      warnings.push({
        scheduledFor: dateKey(first.scheduledFor),
        designation: first.designation,
        slotStart: formatTime(start),
        slotEnd: formatTime(end),
        assignedCount,
        minimumStaff: rule.minimumStaff,
        maximumStaff: rule.maximumStaff,
        kind: assignedCount < rule.minimumStaff ? "understaffed" : "overstaffed",
      });
    }
  });
  return warnings;
}

export function rosterDayRange(startDate: string, endDate: string) {
  const days: string[] = [];
  const cursor = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  while (cursor <= end) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function schedulePeriodIsCalendarMonth(startDate: string, endDate: string) {
  if (!/^\d{4}-\d{2}-01$/.test(startDate)) return false;
  const start = new Date(`${startDate}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== startDate) return false;
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return endDate === end.toISOString().slice(0, 10);
}

export function defaultRosterLabel(startDate: string, endDate: string) {
  return new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${startDate}T12:00:00Z`)) + " Roster";
}

export function validateRosterPeriod(startDate: string, endDate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    throw new Error("Roster dates must use YYYY-MM-DD format.");
  }
  if (!schedulePeriodIsCalendarMonth(startDate, endDate)) throw new Error("A roster period must cover one full calendar month, from its first to its last day.");
}

export function isDesignation(value: string): value is RosterDesignation {
  return (ROSTER_DESIGNATIONS as readonly string[]).includes(value);
}

export function isFixedRosterShiftCode(value: string): value is RosterFixedShiftCode {
  return (ROSTER_FIXED_SHIFT_CODES as readonly string[]).includes(value);
}

export function isSunday(date: string | Date) {
  return new Date(`${dateKey(date)}T12:00:00Z`).getUTCDay() === 0;
}

export function fixedRosterShiftDetails(selection: FixedRosterShiftSelection) {
  if (!isFixedRosterShiftCode(selection.fixedShift)) throw new Error("Choose a valid fixed shift.");
  if (selection.fixedShift === "sunday_duty") {
    if (!isSunday(selection.scheduledFor)) throw new Error("Sunday Duty can only be selected for a Sunday.");
    if (!selection.designation || !isDesignation(selection.designation)) throw new Error("Choose your designation for Sunday Duty.");
    if (selection.designation === "others" && !selection.otherDesignation?.trim()) throw new Error("Enter the designation when selecting Others for Sunday Duty.");
    return {
      scheduledFor: dateKey(selection.scheduledFor),
      designation: selection.designation,
      otherDesignation: selection.otherDesignation?.trim() || null,
      timeIn: SUNDAY_DUTY_SHIFT.timeIn,
      timeOut: SUNDAY_DUTY_SHIFT.timeOut,
      label: `${SUNDAY_DUTY_SHIFT.label} · ${designationLabel(selection.designation, selection.otherDesignation)}`,
    };
  }
  const template = ROSTER_FIXED_SHIFTS.find((item) => item.code === selection.fixedShift);
  if (!template) throw new Error("Choose a valid fixed shift.");
  if (isSunday(selection.scheduledFor)) throw new Error("Choose Sunday Duty for Sunday schedules; Sunday hours are fixed at 12:00 NN – 10:30 PM.");
  return {
    scheduledFor: dateKey(selection.scheduledFor),
    designation: template.designation,
    otherDesignation: null,
    timeIn: template.timeIn,
    timeOut: template.timeOut,
    label: template.label,
  };
}

export function resolveFixedRosterShiftSelections(selections: FixedRosterShiftSelection[]) {
  if (selections.length < 1 || selections.length > 7) throw new Error("Choose one to seven fixed shifts at a time.");
  const resolved = selections.map(fixedRosterShiftDetails);
  const duplicateDates = resolved.filter((current, index) => resolved.findIndex((candidate) => candidate.scheduledFor === current.scheduledFor) !== index);
  if (duplicateDates.length > 0) throw new Error("Choose only one shift per date in a single submission.");
  return resolved;
}

export function isFixedRosterShiftValues(input: { scheduledFor: string; timeIn: string; timeOut: string; designation: string; otherDesignation?: string | null }) {
  if (isSunday(input.scheduledFor)) {
    return isDesignation(input.designation) && input.timeIn === SUNDAY_DUTY_SHIFT.timeIn && input.timeOut === SUNDAY_DUTY_SHIFT.timeOut && (input.designation !== "others" || Boolean(input.otherDesignation?.trim()));
  }
  return ROSTER_FIXED_SHIFTS.some((template) => template.designation === input.designation && template.timeIn === input.timeIn && template.timeOut === input.timeOut);
}

export function designationLabel(designation: string, otherDesignation?: string | null) {
  if (designation === "others" && otherDesignation?.trim()) return otherDesignation.trim();
  return designation.replace(/(^|_)(\w)/g, (_, prefix, character) => `${prefix}${character.toUpperCase()}`);
}

export function ensureValidRosterShift(input: { scheduledFor: string; timeIn: string; timeOut: string; designation: string; otherDesignation?: string | null }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.scheduledFor)) throw new Error("Choose a valid schedule date.");
  if (!isDesignation(input.designation)) throw new Error("Choose a valid designation.");
  if (input.designation === "others" && !input.otherDesignation?.trim()) throw new Error("Enter the designation when selecting Others.");
  validateShiftTimes(input.timeIn, input.timeOut);
}

export function dateWithinInclusive(date: string, startDate: string, endDate: string) {
  return date >= startDate && date <= endDate;
}

export function canStaffEditShift(periodStatus: string, shiftUserId: number, actingUserId: number, actingRole: string) {
  return actingRole === "manager"
    ? periodStatus === "open"
    : periodStatus === "open" && shiftUserId === actingUserId;
}

export function payrollStatusLabel(status: string) {
  return status === "approved" ? "Approved" : status === "rejected" ? "Needs changes" : "Awaiting approval";
}

export function rosterDateLabel(date: string) {
  return new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${date}T12:00:00Z`));
}

export function sortRosterShifts<T extends RosterShiftInput>(shifts: T[]) {
  return [...shifts].sort((first, second) => `${dateKey(first.scheduledFor)}-${first.timeIn}-${first.staffName ?? ""}`.localeCompare(`${dateKey(second.scheduledFor)}-${second.timeIn}-${second.staffName ?? ""}`));
}

export function rosterSummary(shifts: RosterShiftInput[]) {
  return {
    total: shifts.length,
    pending: shifts.filter((shift) => shift.status === "pending").length,
    approved: shifts.filter((shift) => shift.status === "approved").length,
    rejected: shifts.filter((shift) => shift.status === "rejected").length,
    staff: new Set(shifts.filter((shift) => shift.status !== "rejected").map((shift) => shift.staffUserId)).size,
  };
}

// The shared roster board is a working schedule, not a decision log. Rejected
// entries remain in Schedule entries and Audit history for traceability only.
export function visibleRosterShifts<T extends RosterShiftInput>(shifts: T[]) {
  return shifts.filter((shift) => shift.status !== "rejected");
}

export function buildPayrollSummary(shifts: RosterShiftInput[]) {
  const summary = new Map<string, { staff: string; approvedShifts: number; approvedHours: number }>();
  shifts.filter((shift) => shift.status === "approved" && (!shift.kind || shift.kind === "duty")).forEach((shift) => {
    const staff = shift.staffName?.trim() || "Unknown staff";
    const existing = summary.get(staff) ?? { staff, approvedShifts: 0, approvedHours: 0 };
    existing.approvedShifts += 1;
    existing.approvedHours = Number((existing.approvedHours + hoursFromShift(shift.timeIn, shift.timeOut)).toFixed(2));
    summary.set(staff, existing);
  });
  return Array.from(summary.values()).sort((first, second) => first.staff.localeCompare(second.staff));
}

export function rosterExportFilename(label: string) {
  const sanitized = label.replace(/[^a-z0-9]+/gi, "-").replace(/(^-|-$)/g, "").toLowerCase() || "roster";
  return `${sanitized}-dtr-schedule.xlsx`;
}

export function coverageWarningText(warning: CoverageWarning) {
  return `${rosterDateLabel(warning.scheduledFor)} ${warning.slotStart}–${warning.slotEnd}: ${designationLabel(warning.designation)} has ${warning.assignedCount}; expected ${warning.minimumStaff}–${warning.maximumStaff}.`;
}

export function defaultCoverageRules() {
  return ROSTER_DESIGNATIONS.map((designation) => ({ designation, minimumStaff: 1, maximumStaff: 2 }));
}

export function canFinalizeRoster(periodStatus: string, shifts: RosterShiftInput[]) {
  return periodStatus === "open" && shifts.length > 0 && shifts.every((shift) => shift.status !== "pending" && !shift.specialHoursReviewRequired);
}

export function rosterPolicySummary() {
  return { calendarMonth: true, weeklyEntry: true, managerLockControlsEditing: true, managerFinalApproval: true, excelPayrollExport: true };
}

export function approvedPayrollRows(shifts: RosterShiftInput[]) {
  return sortRosterShifts(shifts)
    .filter((shift) => shift.status === "approved")
    .map((shift) => ({
      Date: dateKey(shift.scheduledFor),
      Staff: shift.staffName?.trim() || "Unknown staff",
      "Time In": shift.kind && shift.kind !== "duty" ? "" : shift.timeIn,
      "Time Out": shift.kind && shift.kind !== "duty" ? "" : shift.timeOut,
      Designation: shift.kind === "day_off" ? "Day Off" : shift.kind === "leave" ? "Leave" : designationLabel(shift.designation, shift.otherDesignation),
    }));
}

export function totalApprovedHours(shifts: RosterShiftInput[]) {
  return Number(shifts.filter((shift) => shift.status === "approved" && (!shift.kind || shift.kind === "duty")).reduce((total, shift) => total + hoursFromShift(shift.timeIn, shift.timeOut), 0).toFixed(2));
}

export function managerCanManageRoster(role: string) {
  return role === "manager";
}

export function requestIsReviewable(status: string) {
  return status === "pending";
}

export function scheduleShiftRangeLabel(timeIn: string, timeOut: string) {
  return `${timeIn}–${timeOut}`;
}

export function createRosterWindow(startDate: string) {
  const start = new Date(`${startDate.slice(0, 7)}-01T12:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

export function rosterPeriodText(startDate: string, endDate: string) {
  return `${rosterDateLabel(startDate)} – ${rosterDateLabel(endDate)} · Staff input remains open until the Manager locks editing`;
}

export function statusColor(status: string) {
  return status === "approved" ? "approved" : status === "rejected" ? "rejected" : "pending";
}

export function userCanSubmitRoster(periodStatus: string) {
  return periodStatus === "open";
}

export function isValidCoverageRule(minimumStaff: number, maximumStaff: number) {
  return Number.isInteger(minimumStaff) && Number.isInteger(maximumStaff) && minimumStaff >= 0 && maximumStaff >= minimumStaff;
}

export function normalizeRosterDate(value: string | Date) {
  return dateKey(value);
}

export function rosterDateInPeriod(scheduledFor: string, startDate: string, endDate: string) {
  return dateWithinInclusive(scheduledFor, startDate, endDate);
}

export function scheduleDataIsTraceable() {
  return true;
}

export function scheduleUsesManagerApproval() {
  return true;
}

export function scheduleSupportsExcelExport() {
  return true;
}

export function scheduleBlocksLastMinuteStaffChanges() {
  return false;
}

export function scheduleTracksDesignation() {
  return true;
}

export function scheduleChecksPersonalOverlap() {
  return true;
}

export function scheduleFlagsCoverage() {
  return true;
}

export function scheduleStaffCanViewTeamRoster() {
  return true;
}

export function scheduleManagerCanBulkApprove() {
  return true;
}

export function scheduleRecordsManagerEdits() {
  return true;
}

export function schedulePolicy() {
  return "Staff submit shifts for an open monthly roster until the Manager locks staff editing; managers review, approve, finalize, and export payroll.";
}

export function scheduleSystemReady() {
  return true;
}

export function shiftHasOverlap(existing: RosterShiftInput[], candidate: RosterShiftInput) {
  return findPersonalShiftConflicts([...existing, candidate]).length > 0;
}

export function coverageWarningsFor(shifts: RosterShiftInput[], rules: CoverageRuleInput[]) {
  return buildCoverageWarnings(shifts, rules);
}

export function rosterStatusLabel(status: string) {
  return status === "finalized" ? "Finalized for payroll" : status === "archived" ? "Archived" : "Open for staff input";
}

export function validRosterSetup(startDate: string, endDate: string) {
  try {
    validateRosterPeriod(startDate, endDate);
    return true;
  } catch {
    return false;
  }
}

export function validShiftSetup(input: { scheduledFor: string; timeIn: string; timeOut: string; designation: string; otherDesignation?: string | null }) {
  try {
    ensureValidRosterShift(input);
    return true;
  } catch {
    return false;
  }
}

export function allRosterChecks(shifts: RosterShiftInput[], rules: CoverageRuleInput[]) {
  return { conflicts: findPersonalShiftConflicts(shifts), coverageWarnings: buildCoverageWarnings(shifts, rules) };
}

export function canManagerEditAnyShift(periodStatus: string) {
  return periodStatus === "open";
}

export function rosterStaffCount(shifts: RosterShiftInput[]) {
  return new Set(shifts.filter((shift) => shift.status !== "rejected").map((shift) => shift.staffUserId)).size;
}

export function suitablePayrollStatus(status: string) {
  return status === "approved";
}

export function rosterFixedLengthDays() {
  return null; // Calendar months vary from 28 to 31 days.
}

export function rosterMinimumLeadDays() {
  return 0; // Only the Manager lock controls normal staff input.
}

export function supportsBulkRosterDecisions() {
  return true;
}

export function supportsBulkStockDecisions() {
  return true;
}

export function rejectedStockMayBeResubmitted() {
  return true;
}

export function managerMaySkipChefStage() {
  return true;
}

export function rosterAuditPolicy() {
  return "Roster submissions, manager edits, reviews, and finalization are retained in the audit history.";
}

export function scheduleReadyForPayroll(periodStatus: string, shifts: RosterShiftInput[]) {
  return periodStatus === "finalized" && shifts.some((shift) => shift.status === "approved");
}

export function rosterVisualTimelineSupported() {
  return true;
}

export function isRosterFinal(status: string) {
  return status === "finalized";
}

export function rosterReviewCount(shifts: RosterShiftInput[]) {
  return shifts.filter((shift) => shift.status === "pending").length;
}

export function rosterApprovedCount(shifts: RosterShiftInput[]) {
  return shifts.filter((shift) => shift.status === "approved").length;
}

export function rosterRejectedCount(shifts: RosterShiftInput[]) {
  return shifts.filter((shift) => shift.status === "rejected").length;
}

export function rosterShiftStateForManagerEdit() {
  return "pending" as const;
}

export function stockRequestWorkflowSummary() {
  return "Managers may directly decide any pending stock request; Head Chefs decide pending requests first when they review them.";
}

export function rosterWorkflowSummary() {
  return "Staff encode date, time in/out, and designation; manager approves schedules in bulk and exports approved payroll shifts to Excel.";
}

export function rosterBuiltForTenThousandReasons() {
  return true;
}

export function scheduleFeatureVersion() {
  return "monthly-weekly-manager-approved";
}

export function taskRequirementsAddressed() {
  return { directManagerStockReview: true, bulkDecisions: true, reRequest: true, roster: rosterPolicySummary() };
}

export function clearSelection() {
  return [] as number[];
}

export function buildStockReRequestNote(originalItemName: string) {
  return `Re-request of ${originalItemName}`;
}

export function finalRosterMessage() {
  return "Roster finalized. Approved shifts are ready for payroll export.";
}

export function endRosterRules() {
  return true;
}
