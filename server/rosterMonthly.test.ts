import { beforeEach, describe, expect, it, vi } from "vitest";
import { rosterRouter } from "./routers/roster";
import {
  rosterMonthlyDb,
  type MonthlyRosterTransaction,
} from "./rosterMonthlyDb";
import { getDb, getApprovedRosterUsers } from "./db";
import type { TrpcContext } from "./_core/context";
import { getTableName } from "drizzle-orm";

vi.mock("./db", () => ({
  getDb: vi.fn(),
  getApprovedRosterUsers: vi.fn().mockResolvedValue([]),
  getRosterCoverageRules: vi.fn().mockResolvedValue([]),
  upsertRosterCoverageRule: vi.fn(),
}));

function caller(role: "staff" | "manager" | "head_chef", id = 1) {
  return rosterRouter.createCaller({
    user: { id, role, name: "Test Staff", isApproved: 1 },
    req: {},
    res: {},
  } as TrpcContext);
}
function period(patch: Record<string, unknown> = {}) {
  return {
    id: 1,
    label: "December 2026",
    startDate: new Date("2026-12-01T00:00:00Z"),
    endDate: new Date("2026-12-31T00:00:00Z"),
    status: "open",
    staffEditsLocked: false,
    createdById: 1,
    ...patch,
  };
}
function shift(patch: Record<string, unknown> = {}) {
  return {
    id: 1,
    rosterPeriodId: 1,
    staffUserId: 1,
    scheduledFor: "2026-12-01",
    fixedShift: "morning_barista",
    timeIn: "07:15",
    timeOut: "16:30",
    designation: "barista",
    otherDesignation: null,
    kind: "duty",
    status: "pending",
    specialHoursId: null,
    specialHoursReviewRequired: false,
    submittedById: 1,
    ...patch,
  };
}
type Memory = {
  period: any;
  shifts: any[];
  specials: any[];
  requests: any[];
  audits: any[];
};
function memory(initial: Partial<Memory> = {}) {
  let state: Memory = {
    period: period(),
    shifts: [],
    specials: [],
    requests: [],
    audits: [],
    ...initial,
  };
  let failureAtAudit = false;
  let successfulAuditsBeforeFailure = 0;
  vi.spyOn(rosterMonthlyDb, "transaction").mockImplementation(
    async (_id, run) => {
      const draft = structuredClone(state);
      const tx = {
        period: draft.period,
        getShifts: async () => draft.shifts,
        getSpecialHours: async () => draft.specials,
        getChangeRequests: async () => draft.requests,
        insertShift: async (values: any) => {
          const id = Math.max(0, ...draft.shifts.map(row => row.id)) + 1;
          draft.shifts.push({ ...shift(), ...values, id });
          return id;
        },
        updateShift: async (id: number, patch: any) => {
          Object.assign(
            draft.shifts.find(row => row.id === id),
            patch
          );
        },
        insertRequest: async (values: any) => {
          const id = Math.max(0, ...draft.requests.map(row => row.id)) + 1;
          draft.requests.push({ ...values, id });
          return id;
        },
        updateRequest: async (id: number, patch: any) => {
          Object.assign(
            draft.requests.find(row => row.id === id),
            patch
          );
        },
        saveSpecialHours: async (id: number | undefined, values: any) => {
          if (id !== undefined)
            Object.assign(
              draft.specials.find(row => row.id === id),
              values
            );
          else {
            id = Math.max(0, ...draft.specials.map(row => row.id)) + 1;
            draft.specials.push({ ...values, id });
          }
          return id;
        },
        deleteSpecialHours: async (id: number) => {
          draft.specials = draft.specials.filter(row => row.id !== id);
        },
        updatePeriod: async (patch: any) => {
          Object.assign(draft.period, patch);
        },
        audit: async (values: any) => {
          if (failureAtAudit && successfulAuditsBeforeFailure-- <= 0)
            throw new Error("Audit unavailable");
          draft.audits.push(values);
        },
      } as MonthlyRosterTransaction;
      const result = await run(tx);
      state = draft;
      return result;
    }
  );
  vi.spyOn(rosterMonthlyDb, "getPeriod").mockImplementation(
    async () => state.period
  );
  vi.spyOn(rosterMonthlyDb, "getShift").mockImplementation(async id =>
    state.shifts.find(row => row.id === id)
  );
  vi.spyOn(rosterMonthlyDb, "getRequest").mockImplementation(async id =>
    state.requests.find(row => row.id === id)
  );
  vi.spyOn(rosterMonthlyDb, "getSpecialHoursRule").mockImplementation(
    async id => state.specials.find(row => row.id === id)
  );
  vi.spyOn(rosterMonthlyDb, "detail").mockImplementation(async () => ({
    shifts: state.shifts.map(row => ({ ...row, staffName: "Test Staff" })),
    auditEvents: state.audits,
    specialHours: state.specials,
    changeRequests: state.requests,
  }));
  vi.spyOn(rosterMonthlyDb, "listPeriods").mockImplementation(async archived =>
    archived || state.period.status !== "archived" ? [state.period] : []
  );
  return {
    get state() {
      return state;
    },
    failAudit(afterSuccessfulAudits = 0) {
      failureAtAudit = true;
      successfulAuditsBeforeFailure = afterSuccessfulAudits;
    },
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(getDb).mockReset();
  vi.mocked(getApprovedRosterUsers).mockResolvedValue([]);
});

describe("monthly roster transactional router", () => {
  it("allows weekday-only weeks and Day Off/Leave, upserting pending and rejected rows atomically", async () => {
    const db = memory({
      shifts: [
        shift(),
        shift({ id: 2, scheduledFor: "2026-12-02", status: "rejected" }),
      ],
    });
    const result = await caller("staff").submitWeek({
      rosterPeriodId: 1,
      weekStart: "2026-11-30",
      selections: [
        { scheduledFor: "2026-12-01", fixedShift: "night_barista" },
        { scheduledFor: "2026-12-02", fixedShift: "day_off" },
        { scheduledFor: "2026-12-03", fixedShift: "leave" },
      ],
    });
    expect(result.ids).toEqual([1, 2, 3]);
    expect(db.state.shifts).toHaveLength(3);
    expect(db.state.shifts.map(row => row.kind)).toEqual([
      "duty",
      "day_off",
      "leave",
    ]);
    expect(db.state.shifts.every(row => row.status === "pending")).toBe(true);
    expect(db.state.audits).toHaveLength(3);
  });
  it("rolls back every weekly write if audit persistence fails", async () => {
    const db = memory({ shifts: [shift()] });
    db.failAudit();
    await expect(
      caller("staff").submitWeek({
        rosterPeriodId: 1,
        weekStart: "2026-11-30",
        selections: [
          { scheduledFor: "2026-12-01", fixedShift: "night_barista" },
        ],
      })
    ).rejects.toThrow("Audit unavailable");
    expect(db.state.shifts[0].fixedShift).toBe("morning_barista");
    expect(db.state.audits).toHaveLength(0);
  });
  it.each([
    {
      weekStart: "2026-12-01",
      selections: [{ scheduledFor: "2026-12-01", fixedShift: "day_off" }],
    },
    {
      weekStart: "2026-11-30",
      selections: [{ scheduledFor: "2026-12-07", fixedShift: "day_off" }],
    },
    {
      weekStart: "2026-11-30",
      selections: [{ scheduledFor: "2026-11-30", fixedShift: "day_off" }],
    },
    {
      weekStart: "2026-11-30",
      selections: [
        { scheduledFor: "2026-12-01", fixedShift: "day_off" },
        { scheduledFor: "2026-12-01", fixedShift: "leave" },
      ],
    },
  ])(
    "rejects malformed, out-of-week, out-of-month or duplicate weekly entries",
    async input => {
      const db = memory();
      await expect(
        caller("staff").submitWeek({ rosterPeriodId: 1, ...input })
      ).rejects.toThrow();
      expect(db.state.shifts).toHaveLength(0);
    }
  );
  it.each([{ status: "finalized" }, { staffEditsLocked: true }])(
    "blocks direct staff submissions when closed/locked but permits emergency requests",
    async patch => {
      const db = memory({
        period: period(patch),
        shifts: [shift({ status: "approved" })],
      });
      await expect(
        caller("staff").submitWeek({
          rosterPeriodId: 1,
          weekStart: "2026-11-30",
          selections: [{ scheduledFor: "2026-12-02", fixedShift: "day_off" }],
        })
      ).rejects.toThrow();
      await caller("staff").requestChange({
        shiftId: 1,
        selection: { scheduledFor: "2026-12-01", fixedShift: "day_off" },
        reason: "Emergency",
      });
      expect(db.state.requests).toHaveLength(1);
      expect(db.state.shifts[0].status).toBe("approved");
      expect(db.state.shifts[0].timeIn).toBe("07:15");
    }
  );
  it("prevents staff direct edits of approved entries", async () => {
    memory({ shifts: [shift({ status: "approved" })] });
    await expect(
      caller("staff").submitWeek({
        rosterPeriodId: 1,
        weekStart: "2026-11-30",
        selections: [{ scheduledFor: "2026-12-01", fixedShift: "day_off" }],
      })
    ).rejects.toThrow("Approved shifts");
    await expect(
      caller("staff").updateShift({
        id: 1,
        scheduledFor: "2026-12-01",
        timeIn: "16:30",
        timeOut: "23:30",
        designation: "barista",
      })
    ).rejects.toThrow("Approved shifts");
  });
  it("restricts emergency requests to owner, original day and fixed duty/Day Off", async () => {
    const db = memory({ shifts: [shift({ staffUserId: 2 })] });
    const request = {
      shiftId: 1,
      selection: { scheduledFor: "2026-12-01", fixedShift: "day_off" },
      reason: "Emergency",
    };
    await expect(caller("staff").requestChange(request)).rejects.toThrow(
      "own schedule"
    );
    await expect(
      caller("staff", 2).requestChange({
        ...request,
        selection: { scheduledFor: "2026-12-02", fixedShift: "day_off" },
      })
    ).rejects.toThrow("target day");
    await expect(
      caller("staff", 2).requestChange({
        ...request,
        selection: { scheduledFor: "2026-12-01", fixedShift: "leave" },
      })
    ).rejects.toThrow("not Leave");
    await expect(
      caller("staff", 2).requestChange({
        ...request,
        selection: { scheduledFor: "2026-12-01", fixedShift: "custom" },
      })
    ).rejects.toThrow("valid fixed");
    await caller("manager").requestChange(request);
    expect(db.state.requests).toHaveLength(1);
  });
  it("Manager alone approves emergency changes atomically without unlocking/finalized-state changes", async () => {
    const db = memory({
      period: period({ status: "finalized", staffEditsLocked: true }),
      shifts: [shift({ status: "approved" })],
    });
    const { id } = await caller("staff").requestChange({
      shiftId: 1,
      selection: { scheduledFor: "2026-12-01", fixedShift: "day_off" },
      reason: "Family emergency",
    });
    await expect(
      caller("head_chef").reviewChangeRequest({ id, approved: true })
    ).rejects.toThrow("Only Manager");
    await caller("manager").reviewChangeRequest({
      id,
      approved: true,
      note: "Approved emergency",
    });
    expect(db.state.shifts[0]).toMatchObject({
      kind: "day_off",
      status: "approved",
      timeIn: "00:00",
    });
    expect(db.state.period).toMatchObject({
      status: "finalized",
      staffEditsLocked: true,
    });
    expect(db.state.requests[0]).toMatchObject({
      status: "approved",
      reviewedById: 1,
    });
    await expect(
      caller("manager").reviewChangeRequest({ id, approved: true })
    ).rejects.toThrow("pending");
  });
  it("rejects stale original shift without overwriting current values", async () => {
    const db = memory({ shifts: [shift({ status: "approved" })] });
    const { id } = await caller("staff").requestChange({
      shiftId: 1,
      selection: { scheduledFor: "2026-12-01", fixedShift: "day_off" },
      reason: "Emergency",
    });
    db.state.shifts[0].timeOut = "17:00";
    await expect(
      caller("manager").reviewChangeRequest({ id, approved: true })
    ).rejects.toThrow("original shift changed");
    expect(db.state.shifts[0].timeOut).toBe("17:00");
    expect(db.state.requests[0].status).toBe("pending");
    await caller("manager").reviewChangeRequest({
      id,
      approved: false,
      note: "Stale",
    });
    expect(db.state.requests[0].status).toBe("rejected");
  });
  it("rejects changed special hours when approving a previously proposed fixed shift", async () => {
    const db = memory({ shifts: [shift({ status: "approved" })] });
    const { id } = await caller("staff").requestChange({
      shiftId: 1,
      selection: { scheduledFor: "2026-12-01", fixedShift: "night_barista" },
      reason: "Emergency",
    });
    await caller("manager").setSpecialHours({
      rosterPeriodId: 1,
      scheduledFor: "2026-12-01",
      fixedShift: "night_barista",
      timeIn: "15:00",
      timeOut: "22:00",
      note: "Event",
    });
    await expect(
      caller("manager").reviewChangeRequest({ id, approved: true })
    ).rejects.toThrow("Special hours changed");
    expect(db.state.shifts[0].fixedShift).toBe("morning_barista");
  });
  it("flags only affected fixed code entries, never silently changing times", async () => {
    const db = memory({
      shifts: [
        shift({ status: "approved" }),
        shift({
          id: 2,
          staffUserId: 2,
          fixedShift: "night_barista",
          timeIn: "16:30",
          timeOut: "23:30",
        }),
        shift({ id: 3, staffUserId: 3, status: "rejected" }),
        shift({ id: 4, staffUserId: 4, fixedShift: null }),
      ],
    });
    const result = await caller("manager").setSpecialHours({
      rosterPeriodId: 1,
      scheduledFor: "2026-12-01",
      fixedShift: "morning_barista",
      timeIn: "09:00",
      timeOut: "17:00",
      note: "Holiday",
    });
    expect(result.flagged).toBe(2);
    expect(db.state.shifts.map(row => row.specialHoursReviewRequired)).toEqual([
      true,
      false,
      false,
      true,
    ]);
    expect(db.state.shifts[0].timeIn).toBe("07:15");
    expect(db.state.shifts[0].status).toBe("approved");
    await expect(
      caller("staff").submitWeek({
        rosterPeriodId: 1,
        weekStart: "2026-11-30",
        selections: [{ scheduledFor: "2026-12-01", fixedShift: "day_off" }],
      })
    ).rejects.toThrow();
  });
  it("does not flag wildcard roles shadowed by exact-role Sunday exceptions", async () => {
    const db = memory({
      shifts: [
        shift({
          scheduledFor: "2026-12-06",
          fixedShift: "sunday_duty",
          designation: "cook",
          timeIn: "11:00",
          timeOut: "21:00",
        }),
        shift({
          id: 2,
          staffUserId: 2,
          scheduledFor: "2026-12-06",
          fixedShift: "sunday_duty",
          timeIn: "12:00",
          timeOut: "22:30",
        }),
      ],
      specials: [
        {
          id: 8,
          rosterPeriodId: 1,
          scheduledFor: "2026-12-06",
          fixedShift: "sunday_duty",
          designation: "cook",
          timeIn: "11:00",
          timeOut: "21:00",
        },
      ],
    });
    const result = await caller("manager").setSpecialHours({
      rosterPeriodId: 1,
      scheduledFor: "2026-12-06",
      fixedShift: "sunday_duty",
      timeIn: "10:00",
      timeOut: "20:00",
      note: "Event",
    });
    expect(result.flagged).toBe(1);
    expect(db.state.shifts.map(row => row.specialHoursReviewRequired)).toEqual([
      false,
      true,
    ]);
  });
  it("blocks flagged approvals, exports and finalization until an explicit Manager review", async () => {
    const db = memory({ shifts: [shift({ status: "approved" })] });
    await caller("manager").setSpecialHours({
      rosterPeriodId: 1,
      scheduledFor: "2026-12-01",
      fixedShift: "morning_barista",
      timeIn: "09:00",
      timeOut: "17:00",
      note: "Holiday",
    });
    await expect(
      caller("manager").exportDtrSchedule({ rosterPeriodId: 1 })
    ).rejects.toThrow("unresolved special-hours");
    await expect(
      caller("manager").finalizePeriod({ rosterPeriodId: 1 })
    ).rejects.toThrow("special-hours");
    db.state.shifts[0].status = "pending";
    await expect(
      caller("manager").reviewShifts({
        rosterPeriodId: 1,
        shiftIds: [1],
        approved: true,
      })
    ).rejects.toThrow("special-hours");
    await caller("manager").resolveSpecialHoursReview({
      shiftId: 1,
      applySpecial: true,
      note: "Use event hours",
    });
    expect(db.state.shifts[0]).toMatchObject({
      timeIn: "09:00",
      timeOut: "17:00",
      status: "approved",
      specialHoursReviewRequired: false,
    });
    expect(
      (await caller("manager").exportDtrSchedule({ rosterPeriodId: 1 }))
        .dtrRows[0]
    ).not.toHaveProperty("Hours");
  });
  it("removing special hours flags affected entries; apply restores regular fixed hours", async () => {
    const db = memory({
      period: period({ status: "finalized", staffEditsLocked: true }),
      shifts: [
        shift({
          status: "approved",
          timeIn: "09:00",
          timeOut: "17:00",
          specialHoursId: 1,
        }),
      ],
      specials: [
        {
          id: 1,
          rosterPeriodId: 1,
          scheduledFor: "2026-12-01",
          fixedShift: "morning_barista",
          designation: null,
          timeIn: "09:00",
          timeOut: "17:00",
        },
      ],
    });
    expect(
      (await caller("manager").removeSpecialHours({ id: 1 })).flagged
    ).toBe(1);
    expect(db.state.shifts[0].timeIn).toBe("09:00");
    await caller("manager").resolveSpecialHoursReview({
      shiftId: 1,
      applySpecial: true,
      note: "Revert to regular",
    });
    expect(db.state.shifts[0]).toMatchObject({
      timeIn: "07:15",
      status: "approved",
      specialHoursId: null,
      specialHoursReviewRequired: false,
    });
    expect(db.state.period).toMatchObject({
      status: "finalized",
      staffEditsLocked: true,
    });
  });
  it("keep clears a flag with mandatory audit note but preserves original times/status", async () => {
    const db = memory({
      shifts: [shift({ status: "approved", specialHoursReviewRequired: true })],
    });
    await expect(
      caller("manager").resolveSpecialHoursReview({
        shiftId: 1,
        applySpecial: false,
        note: " ",
      })
    ).rejects.toThrow();
    await caller("manager").resolveSpecialHoursReview({
      shiftId: 1,
      applySpecial: false,
      note: "Keep originally approved hours",
    });
    expect(db.state.shifts[0]).toMatchObject({
      timeIn: "07:15",
      status: "approved",
      specialHoursReviewRequired: false,
    });
    expect(db.state.audits[0].action).toBe("special_hours_kept");
  });
  it("blocks finalization on pending emergency requests", async () => {
    memory({ shifts: [shift({ status: "approved" })] });
    await caller("staff").requestChange({
      shiftId: 1,
      selection: { scheduledFor: "2026-12-01", fixedShift: "day_off" },
      reason: "Emergency",
    });
    await expect(
      caller("manager").finalizePeriod({ rosterPeriodId: 1 })
    ).rejects.toThrow("pending emergency");
  });
  it("enforces archived visibility and Manager-only archived export with blank off/leave times", async () => {
    const db = memory({
      period: period({ status: "archived" }),
      shifts: [
        shift({
          status: "approved",
          kind: "day_off",
          fixedShift: "day_off",
          designation: "day_off",
          timeIn: "00:00",
          timeOut: "00:00",
        }),
      ],
    });
    expect(await caller("staff").listPeriods()).toEqual([]);
    await expect(
      caller("staff").listPeriods({ includeArchived: true })
    ).rejects.toThrow("Only Manager");
    await expect(
      caller("head_chef").detail({ rosterPeriodId: 1 })
    ).rejects.toThrow("Archived");
    await expect(
      caller("head_chef").exportDtrSchedule({ rosterPeriodId: 1 })
    ).rejects.toThrow("Archived");
    const result = await caller("manager").exportDtrSchedule({
      rosterPeriodId: 1,
    });
    expect(result.dtrRows[0]).toMatchObject({
      Date: "2026-12-01",
      Staff: "Test Staff",
      "Time In": "",
      "Time Out": "",
      Designation: "Day Off",
    });
    expect(Object.keys(result.dtrRows[0])).toEqual([
      "Date",
      "Staff",
      "Time In",
      "Time Out",
      "Designation",
    ]);
    await expect(
      caller("manager").requestChange({
        shiftId: 1,
        selection: {
          scheduledFor: "2026-12-01",
          fixedShift: "morning_barista",
        },
        reason: "Emergency",
      })
    ).rejects.toThrow("Archived");
    expect(db.state.requests).toHaveLength(0);
  });
  it("returns only the requester's own proposals and Manager-only audit payload", async () => {
    memory({
      shifts: [shift()],
      requests: [
        { id: 1, requestedById: 1, reason: "Private emergency" },
        { id: 2, requestedById: 2, reason: "Other staff private emergency" },
      ],
      audits: [
        { id: 1, details: "Private request details", beforeValue: "private" },
      ],
    });
    const staff = await caller("staff").detail({ rosterPeriodId: 1 });
    expect(staff.shifts).toHaveLength(1);
    expect(staff.changeRequests.map(row => row.id)).toEqual([1]);
    expect(staff.auditEvents).toEqual([]);
    expect(
      (await caller("head_chef", 3).detail({ rosterPeriodId: 1 }))
        .changeRequests
    ).toEqual([]);
    const manager = await caller("manager").detail({ rosterPeriodId: 1 });
    expect(manager.changeRequests).toHaveLength(2);
    expect(manager.auditEvents).toHaveLength(1);
  });
  it("rejects wrong Sunday raw hours and retains manager custom weekday compatibility", async () => {
    const db = memory();
    await expect(
      caller("manager").managerAddShift({
        rosterPeriodId: 1,
        staffUserId: 2,
        scheduledFor: "2026-12-06",
        timeIn: "12:00",
        timeOut: "21:30",
        designation: "barista",
      })
    ).rejects.toThrow("12:00–22:30");
    await caller("manager").managerAddShift({
      rosterPeriodId: 1,
      staffUserId: 2,
      scheduledFor: "2026-12-01",
      timeIn: "09:00",
      timeOut: "17:00",
      designation: "barista",
    });
    expect(db.state.shifts[0]).toMatchObject({
      fixedShift: null,
      kind: "duty",
      status: "pending",
    });
  });
  it("disallows malformed special-hour code/day and nonmanager management", async () => {
    memory();
    const rule = {
      rosterPeriodId: 1,
      scheduledFor: "2026-12-06",
      fixedShift: "morning_barista" as const,
      timeIn: "09:00",
      timeOut: "17:00",
      note: "Holiday",
    };
    await expect(caller("staff").setSpecialHours(rule)).rejects.toThrow(
      "Only Manager"
    );
    await expect(caller("manager").setSpecialHours(rule)).rejects.toThrow(
      "Sundays require"
    );
  });
});

describe("monthly persistence lock order (fake Drizzle only)", () => {
  function adapter(selectResults: any[][]) {
    const calls: string[] = [];
    let selection = 0;
    const tx = {
      select: () => {
        const index = selection++;
        const chain: any = {
          from: (table: any) => {
            calls.push(`select:${getTableName(table)}`);
            return chain;
          },
          where: () => chain,
          orderBy: () => chain,
          limit: () => chain,
          for: (mode: string) => {
            calls.push(`lock:${mode}`);
            return Promise.resolve(selectResults[index] ?? []);
          },
        };
        return chain;
      },
      insert: (table: any) => ({
        values: async (_values: any) => {
          calls.push(`insert:${getTableName(table)}`);
          return [{ insertId: 10 }];
        },
      }),
    };
    vi.mocked(getDb).mockResolvedValue({
      transaction: async (run: any) => run(tx),
    } as any);
    return calls;
  }
  it("locks a shared approved Manager row before overlap lookup/insertion/audit", async () => {
    const calls = adapter([[{ id: 1 }], []]);
    await expect(
      rosterMonthlyDb.createPeriod({
        label: "December",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        createdById: 2,
      })
    ).resolves.toBe(10);
    expect(calls).toEqual([
      "select:users",
      "lock:update",
      "select:roster_periods",
      "lock:update",
      "insert:roster_periods",
      "insert:roster_audit_events",
    ]);
  });
  it("rejects duplicate or overlapping periods without writing anything", async () => {
    const calls = adapter([[{ id: 1 }], [{ id: 5 }]]);
    await expect(
      rosterMonthlyDb.createPeriod({
        label: "December",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        createdById: 1,
      })
    ).rejects.toThrow("already exists");
    expect(calls.some(call => call.startsWith("insert:"))).toBe(false);
  });
  it("locks period before invoking any mutation callback", async () => {
    const calls = adapter([[period()]]);
    await rosterMonthlyDb.transaction(1, async tx => {
      expect(tx.period!.id).toBe(1);
      calls.push("callback");
      return true;
    });
    expect(calls).toEqual(["select:roster_periods", "lock:update", "callback"]);
  });
});

function fullMonthChoices(month: string, days: number) {
  return Array.from({ length: days }, (_, index) => {
    const scheduledFor = `${month}-${String(index + 1).padStart(2, "0")}`;
    return {
      scheduledFor,
      fixedShift:
        new Date(`${scheduledFor}T00:00:00Z`).getUTCDay() === 0
          ? "sunday_duty"
          : "morning_barista",
      designation: "barista",
    };
  });
}

describe("full-month schedule submission", () => {
  it.each([
    ["2027-02", 28],
    ["2028-02", 29],
    ["2026-11", 30],
    ["2026-12", 31],
  ] as const)(
    "accepts all %s dates in one atomic %i-day batch",
    async (month, days) => {
      const db = memory({
        period: period({
          startDate: new Date(`${month}-01T00:00:00Z`),
          endDate: new Date(`${month}-${days}T00:00:00Z`),
        }),
      });
      const result = await caller("staff").submitMonth({
        rosterPeriodId: 1,
        selections: fullMonthChoices(month, days),
      });
      expect(result.ids).toHaveLength(days);
      expect(db.state.shifts).toHaveLength(days);
      expect(db.state.audits).toHaveLength(days);
      expect(db.state.shifts.at(-1).scheduledFor).toBe(`${month}-${days}`);
      expect(
        db.state.shifts
          .filter(row => row.fixedShift === "sunday_duty")
          .every(row => row.timeIn === "12:00" && row.timeOut === "22:30")
      ).toBe(true);
    }
  );
  it("accepts sparse entries across weeks without changing unselected saved dates", async () => {
    const db = memory({
      shifts: [
        shift({ id: 8, scheduledFor: "2026-12-15", status: "approved" }),
      ],
    });
    await caller("staff").submitMonth({
      rosterPeriodId: 1,
      selections: [
        { scheduledFor: "2026-12-01", fixedShift: "day_off" },
        { scheduledFor: "2026-12-31", fixedShift: "leave" },
      ],
    });
    expect(db.state.shifts).toHaveLength(3);
    expect(db.state.shifts.find(row => row.id === 8)?.status).toBe("approved");
    expect(db.state.shifts.map(row => row.kind)).toEqual([
      "duty",
      "day_off",
      "leave",
    ]);
  });
  it.each([
    [{ scheduledFor: "2027-01-01", fixedShift: "day_off" }],
    [{ scheduledFor: "2026-11-30", fixedShift: "day_off" }],
    [
      { scheduledFor: "2026-12-01", fixedShift: "day_off" },
      { scheduledFor: "2026-12-01", fixedShift: "leave" },
    ],
    [{ scheduledFor: "2026-12-06", fixedShift: "morning_barista" }],
  ])(
    "rejects out-of-month, duplicate or invalid Sunday choices without writes",
    async selections => {
      const db = memory();
      await expect(
        caller("staff").submitMonth({ rosterPeriodId: 1, selections })
      ).rejects.toThrow();
      expect(db.state.shifts).toHaveLength(0);
      expect(db.state.audits).toHaveLength(0);
    }
  );
  it("rejects empty and oversized month submissions", async () => {
    const db = memory();
    await expect(
      caller("staff").submitMonth({ rosterPeriodId: 1, selections: [] })
    ).rejects.toThrow();
    await expect(
      caller("staff").submitMonth({
        rosterPeriodId: 1,
        selections: Array(32).fill({
          scheduledFor: "2026-12-01",
          fixedShift: "day_off",
        }),
      })
    ).rejects.toThrow();
    expect(db.state.shifts).toHaveLength(0);
  });
  it.each([
    { staffEditsLocked: true },
    { status: "finalized" },
    { status: "archived" },
  ])("preserves staff lock/finalization/archive protections", async patch => {
    const db = memory({ period: period(patch) });
    await expect(
      caller("staff").submitMonth({
        rosterPeriodId: 1,
        selections: fullMonthChoices("2026-12", 31),
      })
    ).rejects.toThrow();
    expect(db.state.shifts).toHaveLength(0);
  });
  it.each([{ status: "approved" }, { specialHoursReviewRequired: true }])(
    "rejects an entire batch when one saved entry is protected",
    async patch => {
      const db = memory({
        shifts: [shift({ scheduledFor: "2026-12-31", ...patch })],
      });
      await expect(
        caller("staff").submitMonth({
          rosterPeriodId: 1,
          selections: fullMonthChoices("2026-12", 31),
        })
      ).rejects.toThrow();
      expect(db.state.shifts).toHaveLength(1);
      expect(db.state.audits).toHaveLength(0);
    }
  );
  it("rolls back earlier month inserts and edits when a later audit write fails", async () => {
    const db = memory({ shifts: [shift()] });
    db.failAudit(2);
    await expect(
      caller("staff").submitMonth({
        rosterPeriodId: 1,
        selections: fullMonthChoices("2026-12", 31).map(row => ({
          ...row,
          fixedShift: "day_off",
        })),
      })
    ).rejects.toThrow("Audit unavailable");
    expect(db.state.shifts).toHaveLength(1);
    expect(db.state.shifts[0].fixedShift).toBe("morning_barista");
    expect(db.state.audits).toHaveLength(0);
  });
});

describe("Manager monthly entry for staff", () => {
  const selections = [
    { scheduledFor: "2026-12-01", fixedShift: "day_off" },
    {
      scheduledFor: "2026-12-06",
      fixedShift: "sunday_duty",
      designation: "cook",
    },
    { scheduledFor: "2026-12-31", fixedShift: "leave" },
  ];
  function approvedTarget() {
    vi.mocked(getApprovedRosterUsers).mockResolvedValue([
      { id: 2, name: "Staff Two", role: "staff" },
    ]);
  }
  it("adds duty/Day Off/Leave on behalf while locked, preserving Manager attribution and pending review", async () => {
    approvedTarget();
    const db = memory({
      period: period({ staffEditsLocked: true }),
      shifts: [shift({ staffUserId: 1 })],
    });
    const result = await caller("manager").managerSubmitMonth({
      rosterPeriodId: 1,
      staffUserId: 2,
      selections,
    });
    expect(result.ids).toHaveLength(3);
    const saved = db.state.shifts.filter(row => row.staffUserId === 2);
    expect(saved).toHaveLength(3);
    expect(
      saved.every(row => row.submittedById === 1 && row.status === "pending")
    ).toBe(true);
    expect(db.state.shifts[0].fixedShift).toBe("morning_barista");
    expect(
      db.state.audits.every(
        row => row.performedById === 1 && row.action === "manager_shift_added"
      )
    ).toBe(true);
    expect(JSON.parse(db.state.audits[0].afterValue)).toMatchObject({
      staffUserId: 2,
      submittedById: 1,
    });
  });
  it("upserts only the selected staff member's pending/rejected entries", async () => {
    approvedTarget();
    const db = memory({
      shifts: [
        shift(),
        shift({ id: 2, staffUserId: 2 }),
        shift({
          id: 3,
          staffUserId: 2,
          scheduledFor: "2026-12-31",
          status: "rejected",
        }),
      ],
    });
    await caller("manager").managerSubmitMonth({
      rosterPeriodId: 1,
      staffUserId: 2,
      selections,
    });
    expect(db.state.shifts).toHaveLength(4);
    expect(db.state.shifts.find(row => row.id === 1)?.fixedShift).toBe(
      "morning_barista"
    );
    expect(db.state.shifts.find(row => row.id === 2)?.kind).toBe("day_off");
    expect(db.state.shifts.find(row => row.id === 3)?.kind).toBe("leave");
    expect(db.state.audits[0].action).toBe("manager_shift_edited");
  });
  it("accepts an entire 31-day month for the selected staff member", async () => {
    approvedTarget();
    const db = memory();
    await caller("manager").managerSubmitMonth({
      rosterPeriodId: 1,
      staffUserId: 2,
      selections: fullMonthChoices("2026-12", 31),
    });
    expect(db.state.shifts).toHaveLength(31);
    expect(
      db.state.shifts.every(
        row => row.staffUserId === 2 && row.submittedById === 1
      )
    ).toBe(true);
  });
  it.each(["staff", "head_chef"] as const)(
    "denies %s access to the on-behalf API",
    async role => {
      approvedTarget();
      const db = memory();
      await expect(
        caller(role).managerSubmitMonth({
          rosterPeriodId: 1,
          staffUserId: 2,
          selections,
        })
      ).rejects.toThrow("Only Manager");
      expect(db.state.shifts).toHaveLength(0);
    }
  );
  it("rejects unapproved/nonexistent staff targets", async () => {
    const db = memory();
    await expect(
      caller("manager").managerSubmitMonth({
        rosterPeriodId: 1,
        staffUserId: 2,
        selections,
      })
    ).rejects.toThrow("approved staff account");
    expect(db.state.shifts).toHaveLength(0);
  });
  it.each([{ status: "archived" }, { status: "finalized" }])(
    "does not bypass archived or finalized roster safeguards",
    async patch => {
      approvedTarget();
      const db = memory({ period: period(patch) });
      await expect(
        caller("manager").managerSubmitMonth({
          rosterPeriodId: 1,
          staffUserId: 2,
          selections,
        })
      ).rejects.toThrow();
      expect(db.state.shifts).toHaveLength(0);
    }
  );
  it.each([{ status: "approved" }, { specialHoursReviewRequired: true }])(
    "does not silently replace approved or flagged staff schedules",
    async patch => {
      approvedTarget();
      const db = memory({
        shifts: [
          shift({ staffUserId: 2, scheduledFor: "2026-12-31", ...patch }),
        ],
      });
      await expect(
        caller("manager").managerSubmitMonth({
          rosterPeriodId: 1,
          staffUserId: 2,
          selections,
        })
      ).rejects.toThrow();
      expect(db.state.shifts).toHaveLength(1);
      expect(db.state.audits).toHaveLength(0);
    }
  );
});
