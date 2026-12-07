import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rosterRouter } from './routers/roster';
import type { TrpcContext } from './_core/context';

const state = vi.hoisted(() => ({ period: {} as any, shifts: [] as any[], nextId: 21, audit: vi.fn(), updatePeriod: vi.fn(), updateShift: vi.fn(), insertShift: vi.fn(), createPeriod: vi.fn() }));
vi.mock('./db', () => ({getApprovedRosterUsers:vi.fn().mockResolvedValue([]),getRosterCoverageRules:vi.fn().mockResolvedValue([]),upsertRosterCoverageRule:vi.fn()}));
vi.mock('./rosterMonthlyDb', () => ({rosterMonthlyDb: {
  createPeriod: (...args:any[]) => state.createPeriod(...args),
  getPeriod: async () => state.period,
  getShift: async (id:number) => state.shifts.find(s => s.id === id),
  listPeriods: async (includeArchived:boolean) => includeArchived || state.period.status !== 'archived' ? [state.period] : [],
  detail: async () => ({shifts:state.shifts,auditEvents:[],specialHours:[],changeRequests:[]}),
  transaction: async (_id:number, run:any) => run({
    period: state.period, getShifts:async () => state.shifts, getSpecialHours:async () => [], getChangeRequests:async () => [],
    insertShift: async (values:any) => {state.insertShift(values);return state.nextId++;},
    updateShift: (...args:any[]) => state.updateShift(...args), updatePeriod:(...args:any[]) => state.updatePeriod(...args), audit:(...args:any[]) => state.audit(...args),
  }),
}}));
function caller(role:'staff'|'head_chef'|'manager') {
  return rosterRouter.createCaller({user:{id:1,role,isApproved:1},req:{},res:{}} as TrpcContext);
}
const fixed = {scheduledFor:'2026-12-01',timeIn:'07:15',timeOut:'16:30',designation:'barista'};
function shift(status='pending') {return {id:4,rosterPeriodId:1,staffUserId:1,staffName:'Coffee Staff',...fixed,kind:'duty',fixedShift:'morning_barista',status,specialHoursId:null,specialHoursReviewRequired:false,otherDesignation:null};}
beforeEach(() => {
  vi.clearAllMocks();
  state.period = {id:1,label:'December 2026 Roster',startDate:'2026-12-01',endDate:'2026-12-31',submissionDeadline:'2026-11-01',status:'open',staffEditsLocked:false};
  state.shifts=[];state.nextId=21;state.createPeriod.mockResolvedValue(1);
});

describe('retained roster controls on calendar-month API', () => {
  it('allows only the Manager to create a complete calendar month', async () => {
    const month={label:'December 2026',startDate:'2026-12-01',endDate:'2026-12-31'};
    await expect(caller('staff').createPeriod(month)).rejects.toThrow('Only Manager');
    await expect(caller('manager').createPeriod(month)).resolves.toMatchObject({success:true,id:1});
    await expect(caller('manager').createPeriod({...month,endDate:'2026-12-15'})).rejects.toThrow('calendar month');
    expect(state.createPeriod).toHaveBeenCalledTimes(1);
  });
  it('allows fixed Sunday submission despite a past legacy deadline with the new 22:30 end', async () => {
    await expect(caller('staff').submitShift({rosterPeriodId:1,scheduledFor:'2026-12-06',timeIn:'12:00',timeOut:'22:30',designation:'cook'})).resolves.toMatchObject({success:true});
    expect(state.insertShift).toHaveBeenCalledWith(expect.objectContaining({timeOut:'22:30',fixedShift:'sunday_duty'}));
    await expect(caller('staff').submitShift({rosterPeriodId:1,scheduledFor:'2026-12-06',timeIn:'12:00',timeOut:'21:30',designation:'cook'})).rejects.toThrow('22:30');
  });
  it('accepts weekday-only fixed submissions without demanding Sunday first', async () => {
    await expect(caller('staff').submitFixedShifts({rosterPeriodId:1,selections:[{scheduledFor:'2026-12-01',fixedShift:'morning_barista'},{scheduledFor:'2026-12-02',fixedShift:'day_off'},{scheduledFor:'2026-12-03',fixedShift:'leave'}]})).resolves.toMatchObject({ids:[21,22,23]});
    expect(state.insertShift).toHaveBeenCalledTimes(3);
    expect(state.audit).toHaveBeenCalledTimes(3);
  });
  it('blocks staff custom times on edits but no longer requires keeping a Sunday duty', async () => {
    state.shifts=[shift()];
    await expect(caller('staff').updateShift({id:4,...fixed,timeIn:'09:00'})).rejects.toThrow('fixed shift picker');
    state.shifts=[{...shift(),scheduledFor:'2026-12-06',timeIn:'12:00',timeOut:'22:30',fixedShift:'sunday_duty'}];
    await expect(caller('staff').updateShift({id:4,...fixed})).resolves.toEqual({success:true});
  });
  it('requires Manager review and a shared rejection reason', async () => {
    await expect(caller('staff').reviewShifts({rosterPeriodId:1,shiftIds:[4],approved:true})).rejects.toThrow('Only Manager');
    await expect(caller('manager').reviewShifts({rosterPeriodId:1,shiftIds:[4],approved:false})).rejects.toThrow('common reason');
    state.shifts=[shift()];
    await expect(caller('manager').reviewShifts({rosterPeriodId:1,shiftIds:[4],approved:false,note:'Wrong shift'})).resolves.toMatchObject({reviewed:1});
    expect(state.updateShift).toHaveBeenCalledWith(4,expect.objectContaining({status:'rejected',reviewerNote:'Wrong shift'}));
  });
  it('blocks direct additions and edits under a Manager lock', async () => {
    state.period.staffEditsLocked=true;state.shifts=[shift()];
    await expect(caller('staff').submitShift({rosterPeriodId:1,...fixed})).rejects.toThrow('currently locked');
    await expect(caller('staff').submitWeek({rosterPeriodId:1,weekStart:'2026-11-30',selections:[{scheduledFor:'2026-12-02',fixedShift:'day_off'}]})).rejects.toThrow('currently locked');
    await expect(caller('staff').updateShift({id:4,...fixed})).rejects.toThrow('currently locked');
    expect(state.insertShift).not.toHaveBeenCalled();expect(state.updateShift).not.toHaveBeenCalled();
  });
  it('allows only Manager to change the lock and appends an audit', async () => {
    await expect(caller('staff').setStaffEditLock({rosterPeriodId:1,locked:true})).rejects.toThrow('Only Manager');
    await expect(caller('manager').setStaffEditLock({rosterPeriodId:1,locked:true})).resolves.toMatchObject({locked:true,unchanged:false});
    expect(state.updatePeriod).toHaveBeenCalledWith({staffEditsLocked:true});
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({action:'staff_editing_locked'}));
  });
  it('requires the explicit audited Manager override for an approved shift', async () => {
    state.shifts=[shift('approved')];
    await expect(caller('staff').updateShift({id:4,...fixed})).rejects.toThrow('emergency change request');
    await expect(caller('manager').updateShift({id:4,...fixed})).rejects.toThrow('override');
    state.period.staffEditsLocked=true;
    await expect(caller('manager').overrideApprovedShift({id:4,...fixed,timeIn:'09:00',reason:'Corrected wrong approval'})).resolves.toEqual({success:true});
    expect(state.updateShift).toHaveBeenCalledWith(4,expect.objectContaining({status:'pending',timeIn:'09:00',reviewedById:null}));
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({action:'manager_approval_overridden'}));
  });
  it('allows only Manager to reopen finalized input and records the transition', async () => {
    state.period.status='finalized';state.period.staffEditsLocked=true;
    await expect(caller('staff').reopenFinalizedPeriod({rosterPeriodId:1})).rejects.toThrow('Only Manager');
    await expect(caller('manager').reopenFinalizedPeriod({rosterPeriodId:1})).resolves.toEqual({success:true});
    expect(state.updatePeriod).toHaveBeenCalledWith({status:'open',staffEditsLocked:false,finalizedById:null,finalizedAt:null});
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({action:'period_reopened'}));
    state.period.status='open';
    await expect(caller('manager').reopenFinalizedPeriod({rosterPeriodId:1})).rejects.toThrow('Only a finalized');
  });
  it('exports approved clean DTR rows only to Manager and Head Chef', async () => {
    state.period.status='finalized';state.shifts=[shift('approved')];
    await expect(caller('staff').exportDtrSchedule({rosterPeriodId:1})).rejects.toThrow('Only Manager or Head Chef');
    for (const role of ['head_chef','manager'] as const) {
      const result=await caller(role).exportDtrSchedule({rosterPeriodId:1});
      expect(result.dtrRows).toEqual([{Date:'2026-12-01',Staff:'Coffee Staff','Time In':'07:15','Time Out':'16:30',Designation:'Barista'}]);
      expect(Object.keys(result.dtrRows[0])).toEqual(['Date','Staff','Time In','Time Out','Designation']);
    }
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({action:'dtr_schedule_exported'}));
  });
  it('hides archives by default, keeps Manager archive access, and blocks archived edits', async () => {
    state.period.status='archived';state.shifts=[shift('approved')];
    await expect(caller('manager').listPeriods()).resolves.toEqual([]);
    await expect(caller('manager').listPeriods({includeArchived:true})).resolves.toHaveLength(1);
    await expect(caller('staff').detail({rosterPeriodId:1})).rejects.toThrow('Archived rosters');
    await expect(caller('manager').detail({rosterPeriodId:1})).resolves.toMatchObject({period:{status:'archived'}});
    await expect(caller('manager').setStaffEditLock({rosterPeriodId:1,locked:false})).rejects.toThrow('Archived roster history');
  });
});
