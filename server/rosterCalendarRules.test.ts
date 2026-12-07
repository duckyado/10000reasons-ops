import { describe, expect, it } from 'vitest';
import { approvedPayrollRows, buildCoverageWarnings, buildPayrollSummary, createRosterWindow, defaultRosterLabel, findPersonalShiftConflicts, schedulePeriodIsCalendarMonth, totalApprovedHours, validateRosterPeriod } from '../shared/rosterRules';

describe('calendar-month and non-duty roster rules', () => {
  it.each([['2026-12-01','2026-12-31'],['2026-04-01','2026-04-30'],['2026-02-01','2026-02-28'],['2028-02-01','2028-02-29']])('accepts the complete month %s to %s', (start,end) => {
    expect(schedulePeriodIsCalendarMonth(start,end)).toBe(true);
    expect(() => validateRosterPeriod(start,end)).not.toThrow();
    expect(createRosterWindow(start)).toEqual({startDate:start,endDate:end});
  });
  it.each([['2026-02-01','2026-02-29'],['2026-12-02','2026-12-31'],['2026-12-01','2027-01-01'],['2026-13-01','2026-13-31']])('rejects non-calendar range %s to %s', (start,end) => {
    expect(schedulePeriodIsCalendarMonth(start,end)).toBe(false);
    expect(() => validateRosterPeriod(start,end)).toThrow();
  });
  it('creates a full calendar window and readable month label from a mid-month date', () => {
    expect(createRosterWindow('2026-12-17')).toEqual({startDate:'2026-12-01',endDate:'2026-12-31'});
    expect(defaultRosterLabel('2026-12-01','2026-12-31')).toBe('December 2026 Roster');
  });
  it('ignores Day Off and Leave for overlap, coverage, and hours while exporting clear labels', () => {
    const entries = [
      {id:1,staffUserId:1,staffName:'Staff',scheduledFor:'2026-12-01',timeIn:'07:15',timeOut:'16:30',designation:'barista',kind:'duty' as const,status:'approved' as const},
      {id:2,staffUserId:1,staffName:'Staff',scheduledFor:'2026-12-02',timeIn:'00:00',timeOut:'00:00',designation:'day_off',kind:'day_off' as const,status:'approved' as const},
      {id:3,staffUserId:1,staffName:'Staff',scheduledFor:'2026-12-03',timeIn:'00:00',timeOut:'00:00',designation:'leave',kind:'leave' as const,status:'approved' as const},
    ];
    expect(findPersonalShiftConflicts(entries)).toEqual([]);
    expect(buildCoverageWarnings(entries,[])).toEqual([]);
    expect(totalApprovedHours(entries)).toBe(9.25);
    expect(buildPayrollSummary(entries)).toEqual([{staff:'Staff',approvedShifts:1,approvedHours:9.25}]);
    expect(approvedPayrollRows(entries).slice(1)).toEqual([
      {Date:'2026-12-02',Staff:'Staff','Time In':'','Time Out':'',Designation:'Day Off'},
      {Date:'2026-12-03',Staff:'Staff','Time In':'','Time Out':'',Designation:'Leave'},
    ]);
  });
});
