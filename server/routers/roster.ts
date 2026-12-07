import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  getApprovedRosterUsers,
  getRosterCoverageRules,
  upsertRosterCoverageRule,
} from "../db";
import { protectedProcedure, router } from "../_core/trpc";
import {
  approvedPayrollRows,
  canFinalizeRoster,
  dateKey,
  ensureValidRosterShift,
  findPersonalShiftConflicts,
  isDesignation,
  isSunday,
  isValidCoverageRule,
  ROSTER_DESIGNATIONS,
  ROSTER_FIXED_SHIFT_CODES,
  validateRosterPeriod,
  validateShiftTimes,
} from "../../shared/rosterRules";
import {
  dateRevision,
  availableShiftOptions,
  inferFixedShift,
  mondayOfWeek,
  resolveScheduleSelection,
  shiftSnapshot,
  specialHoursFor,
  validateCalendarDate,
  type ResolvedScheduleSelection,
  type ScheduleSelection,
  type SpecialHoursRecord,
} from "../../shared/rosterMonthly";
import {
  rosterMonthlyDb,
  type MonthlyRosterTransaction,
  type MonthlyShift,
  type MonthlyShiftPatch,
  type MonthlyPeriod,
} from "../rosterMonthlyDb";

const idInput = z.number().int().positive();
const dateInput = z.string().refine(value => {
  try {
    validateCalendarDate(value);
    return true;
  } catch {
    return false;
  }
}, "Choose a valid calendar date in YYYY-MM-DD format.");
const reasonInput = z.string().trim().min(1).max(500);
const selectionInput = z.object({
  scheduledFor: dateInput,
  fixedShift: z.string().min(1).max(40),
  designation: z
    .string()
    .refine(isDesignation, "Choose a valid designation")
    .optional(),
  otherDesignation: z.string().max(100).optional(),
});
/**
 * Monthly/weekly submissions may say what the editor saw for each date.
 * expectedRevision: fingerprint of the person's saved entries for that date
 * ("none" = nothing pending/approved). fillOnly: only fill a date that has no
 * pending/approved entry. Either check failing rejects the whole batch.
 */
const submitSelectionInput = selectionInput.extend({
  expectedRevision: z.string().min(1).max(64).optional(),
  fillOnly: z.boolean().optional(),
});
type SubmitSelection = z.infer<typeof submitSelectionInput>;
const shiftInput = z.object({
  scheduledFor: dateInput,
  timeIn: z.string(),
  timeOut: z.string(),
  designation: z.enum(ROSTER_DESIGNATIONS),
  otherDesignation: z.string().max(100).optional(),
});
type Actor = { id: number; role: string };
type RawShift = z.infer<typeof shiftInput>;

function managerOnly(role: string) {
  if (role !== "manager")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only Manager can manage roster periods and approvals",
    });
}
function fail(
  message: string,
  code: "BAD_REQUEST" | "FORBIDDEN" | "CONFLICT" = "BAD_REQUEST"
): never {
  throw new TRPCError({ code, message });
}
function valid<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    fail(error instanceof Error ? error.message : "Invalid roster selection");
  }
}
function requirePeriod(period: MonthlyPeriod | undefined, role?: string) {
  if (!period)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Roster period not found",
    });
  if (period.status === "archived" && role !== "manager")
    fail("Archived rosters are available only to Manager", "FORBIDDEN");
  return period;
}
function mutablePeriod(tx: MonthlyRosterTransaction) {
  const period = requirePeriod(tx.period, "manager");
  if (period.status === "archived")
    fail("Archived roster history cannot be changed", "FORBIDDEN");
  return period;
}
function staffEditable(
  period: MonthlyPeriod,
  actor: Actor,
  managerBypass = false
) {
  if (period.status !== "open")
    fail(
      "Staff schedule submissions are closed for this roster period",
      "FORBIDDEN"
    );
  if (period.staffEditsLocked && !(managerBypass && actor.role === "manager")) {
    fail(
      "Staff schedule editing is currently locked by the manager for this roster period",
      "FORBIDDEN"
    );
  }
}
function inPeriod(period: MonthlyPeriod, scheduledFor: string) {
  valid(() => validateCalendarDate(scheduledFor));
  if (
    scheduledFor < dateKey(period.startDate) ||
    scheduledFor > dateKey(period.endDate)
  ) {
    fail(
      "The shift date must fall inside the selected calendar-month roster period"
    );
  }
}
function resolve(
  selection: ScheduleSelection,
  specialHours: SpecialHoursRecord[]
) {
  return valid(() => resolveScheduleSelection(selection, specialHours));
}
function schedulePatch(resolved: ResolvedScheduleSelection): MonthlyShiftPatch {
  const { label: _label, ...patch } = resolved;
  return patch;
}
function requireShift(shifts: MonthlyShift[], id: number) {
  const shift = shifts.find(row => row.id === id);
  if (!shift)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Schedule shift not found",
    });
  return shift;
}
function checkCandidate(
  shifts: MonthlyShift[],
  candidate: {
    id?: number;
    staffUserId: number;
    scheduledFor: string | Date;
    timeIn: string;
    timeOut: string;
    designation: string;
    kind?: "duty" | "day_off" | "leave";
    status?: "pending" | "approved" | "rejected";
  },
  excludeIds: number[] = []
) {
  const others = shifts.filter(
    shift =>
      !excludeIds.includes(shift.id) &&
      shift.id !== candidate.id &&
      shift.status !== "rejected" &&
      shift.staffUserId === candidate.staffUserId &&
      dateKey(shift.scheduledFor) === dateKey(candidate.scheduledFor)
  );
  if (
    others.some(
      shift =>
        shift.staffUserId === candidate.staffUserId &&
        dateKey(shift.scheduledFor) === dateKey(candidate.scheduledFor)
    )
  ) {
    fail(
      "Only one schedule entry per staff member per day is allowed, including Day Off and Leave",
      "CONFLICT"
    );
  }
  if (
    findPersonalShiftConflicts([
      ...others.filter(shift => shift.kind === "duty"),
      ...(candidate.kind === "day_off" || candidate.kind === "leave"
        ? []
        : [candidate]),
    ]).length
  )
    fail(
      "This shift overlaps another shift already scheduled for this staff member",
      "CONFLICT"
    );
}
function reviewedPatch(
  approved: boolean,
  actor: Actor,
  note?: string
): MonthlyShiftPatch {
  return {
    status: approved ? "approved" : "rejected",
    reviewedById: actor.id,
    reviewedAt: new Date(),
    reviewerNote: note?.trim() || null,
  };
}
function pendingPatch(): MonthlyShiftPatch {
  return {
    status: "pending",
    reviewedById: null,
    reviewedAt: null,
    reviewerNote: null,
  };
}
async function auditShift(
  tx: MonthlyRosterTransaction,
  actor: Actor,
  id: number,
  action: string,
  details: string,
  before: unknown,
  after: unknown
) {
  await tx.audit({
    rosterPeriodId: tx.period!.id,
    rosterShiftId: id,
    action,
    details,
    beforeValue: before === null ? null : JSON.stringify(before),
    afterValue: after === null ? null : JSON.stringify(after),
    performedById: actor.id,
  });
}
function rawSchedule(
  input: RawShift,
  specials: SpecialHoursRecord[],
  allowCustom: boolean
): MonthlyShiftPatch {
  valid(() => ensureValidRosterShift(input));
  const options = valid(() =>
    availableShiftOptions(input.scheduledFor, specials, input.designation)
  );
  const option = options.find(
    row =>
      row.kind === "duty" &&
      row.designation === input.designation &&
      row.timeIn === input.timeIn &&
      row.timeOut === input.timeOut
  );
  if (option)
    return schedulePatch(
      resolve({ ...input, fixedShift: option.value }, specials)
    );
  // Custom weekday manager forms remain supported. Sunday needs a valid current exception.
  if (isSunday(input.scheduledFor))
    fail(
      "Sunday Duty must use 12:00–22:30 or the current Manager special-hours override"
    );
  if (!allowCustom)
    fail(
      "Staff schedules must use the fixed shift picker and its current special hours"
    );
  return {
    scheduledFor: input.scheduledFor,
    timeIn: input.timeIn,
    timeOut: input.timeOut,
    designation: input.designation,
    otherDesignation: input.otherDesignation?.trim() || null,
    kind: "duty",
    fixedShift: null,
    specialHoursId: null,
    specialHoursReviewRequired: false,
  };
}
async function submitSelections(
  actor: Actor,
  rosterPeriodId: number,
  selections: SubmitSelection[],
  weekStart?: string,
  targetUserId = actor.id,
  managerEntry = false
) {
  return rosterMonthlyDb.transaction(rosterPeriodId, async tx => {
    const period = mutablePeriod(tx);
    if (managerEntry) {
      managerOnly(actor.role);
      const staff = await getApprovedRosterUsers();
      if (!staff.some(user => user.id === targetUserId))
        fail(
          "Choose an approved staff account for Manager schedule entry",
          "FORBIDDEN"
        );
    }
    staffEditable(period, actor, managerEntry);
    if (weekStart !== undefined && mondayOfWeek(weekStart) !== weekStart)
      fail("weekStart must be a Monday in YYYY-MM-DD format");
    if (
      new Set(selections.map(selection => selection.scheduledFor)).size !==
      selections.length
    )
      fail("Choose only one entry per date");
    const specials = await tx.getSpecialHours();
    const shifts = await tx.getShifts();
    // Stale-write protection runs before anything is written.
    const stale = selections.filter(selection => {
      if (selection.expectedRevision === undefined && !selection.fillOnly) return false;
      const forDate = shifts.filter(
        shift =>
          shift.staffUserId === targetUserId &&
          dateKey(shift.scheduledFor) === selection.scheduledFor
      );
      const current = dateRevision(forDate);
      if (selection.fillOnly && current !== "none") return true;
      return (
        selection.expectedRevision !== undefined &&
        selection.expectedRevision !== current
      );
    });
    if (stale.length)
      fail(
        `Schedules changed since this page was loaded (${stale
          .map(selection => selection.scheduledFor)
          .join(", ")}). Nothing was saved. Refresh, review those dates, then submit again.`,
        "CONFLICT"
      );
    const resolved = selections.map(raw => {
      const {
        expectedRevision: _expectedRevision,
        fillOnly: _fillOnly,
        ...selection
      } = raw;
      inPeriod(period, selection.scheduledFor);
      if (
        weekStart !== undefined &&
        mondayOfWeek(selection.scheduledFor) !== weekStart
      )
        fail(
          "Every selected date must belong to the selected Monday–Sunday week"
        );
      return resolve(selection, specials);
    });
    const replacements = resolved.map(selection => {
      const sameDay = shifts.filter(
        shift =>
          shift.staffUserId === targetUserId &&
          dateKey(shift.scheduledFor) === selection.scheduledFor
      );
      if (sameDay.some(shift => shift.status === "approved"))
        fail(
          "Approved shifts cannot be edited directly; submit an emergency change request",
          "FORBIDDEN"
        );
      if (
        sameDay.some(
          shift =>
            shift.status !== "rejected" && shift.specialHoursReviewRequired
        )
      )
        fail(
          "Manager must review this special-hours flag before direct editing"
        );
      if (sameDay.filter(shift => shift.status === "pending").length > 1)
        fail(
          "Manager must review duplicate existing entries first",
          "CONFLICT"
        );
      // Only a pending entry is replaced. Rejected entries stay in history;
      // a resubmission becomes a new pending entry.
      return sameDay.find(shift => shift.status === "pending");
    });
    const excluded = replacements
      .filter((shift): shift is MonthlyShift => Boolean(shift))
      .map(shift => shift.id);
    for (const selection of resolved)
      checkCandidate(
        shifts,
        { ...selection, staffUserId: targetUserId, status: "pending" },
        excluded
      );
    const ids: number[] = [];
    for (let index = 0; index < resolved.length; index++) {
      const existing = replacements[index];
      const patch = {
        ...schedulePatch(resolved[index]),
        ...pendingPatch(),
        submittedById: actor.id,
        submittedAt: new Date(),
      };
      let id: number;
      if (existing) {
        id = existing.id;
        await tx.updateShift(id, patch);
      } else
        id = await tx.insertShift({
          ...patch,
          rosterPeriodId: period.id,
          staffUserId: targetUserId,
          scheduledFor: resolved[index].scheduledFor,
          timeIn: resolved[index].timeIn,
          timeOut: resolved[index].timeOut,
          designation: resolved[index].designation,
          submittedById: actor.id,
        });
      await auditShift(
        tx,
        actor,
        id,
        managerEntry
          ? existing
            ? "manager_shift_edited"
            : "manager_shift_added"
          : existing
            ? "staff_shift_edited"
            : "fixed_shift_submitted",
        `${managerEntry ? `Manager entered for staff #${targetUserId}:` : existing ? "Resubmitted" : "Submitted"} ${resolved[index].label} on ${resolved[index].scheduledFor}.`,
        existing ? shiftSnapshot(existing) : null,
        {
          ...resolved[index],
          staffUserId: targetUserId,
          submittedById: actor.id,
          status: "pending",
        }
      );
      ids.push(id);
    }
    return { success: true as const, ids };
  });
}

export const rosterRouter = router({
  listPeriods: protectedProcedure
    .input(z.object({ includeArchived: z.boolean().optional() }).optional())
    .query(({ input, ctx }) => {
      if (input?.includeArchived) managerOnly(ctx.user.role);
      return rosterMonthlyDb.listPeriods(Boolean(input?.includeArchived));
    }),
  detail: protectedProcedure
    .input(z.object({ rosterPeriodId: idInput }))
    .query(async ({ input, ctx }) => {
      const period = requirePeriod(
        await rosterMonthlyDb.getPeriod(input.rosterPeriodId),
        ctx.user.role
      );
      const detail = await rosterMonthlyDb.detail(period.id);
      return {
        period,
        ...detail,
        auditEvents: ctx.user.role === "manager" ? detail.auditEvents : [],
        changeRequests:
          ctx.user.role === "manager"
            ? detail.changeRequests
            : detail.changeRequests.filter(
                request => request.requestedById === ctx.user.id
              ),
      };
    }),
  listCoverageRules: protectedProcedure.query(() => getRosterCoverageRules()),
  listStaff: protectedProcedure.query(({ ctx }) => {
    managerOnly(ctx.user.role);
    return getApprovedRosterUsers();
  }),
  createPeriod: protectedProcedure
    .input(
      z.object({
        label: z.string().trim().min(1).max(128),
        startDate: dateInput,
        endDate: dateInput,
      })
    )
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      valid(() => validateRosterPeriod(input.startDate, input.endDate));
      const id = await rosterMonthlyDb.createPeriod({
        ...input,
        createdById: ctx.user.id,
      });
      return { success: true, id };
    }),
  submitMonth: protectedProcedure
    .input(
      z.object({
        rosterPeriodId: idInput,
        selections: z.array(submitSelectionInput).min(1).max(31),
      })
    )
    .mutation(({ input, ctx }) =>
      submitSelections(ctx.user, input.rosterPeriodId, input.selections)
    ),
  managerSubmitMonth: protectedProcedure
    .input(
      z.object({
        rosterPeriodId: idInput,
        staffUserId: idInput,
        selections: z.array(submitSelectionInput).min(1).max(31),
      })
    )
    .mutation(({ input, ctx }) => {
      managerOnly(ctx.user.role);
      return submitSelections(
        ctx.user,
        input.rosterPeriodId,
        input.selections,
        undefined,
        input.staffUserId,
        true
      );
    }),
  submitWeek: protectedProcedure
    .input(
      z.object({
        rosterPeriodId: idInput,
        weekStart: dateInput,
        selections: z.array(submitSelectionInput).min(1).max(7),
      })
    )
    .mutation(({ input, ctx }) =>
      submitSelections(
        ctx.user,
        input.rosterPeriodId,
        input.selections,
        input.weekStart
      )
    ),
  submitFixedShifts: protectedProcedure
    .input(
      z.object({
        rosterPeriodId: idInput,
        selections: z.array(submitSelectionInput).min(1).max(7),
      })
    )
    .mutation(({ input, ctx }) =>
      submitSelections(ctx.user, input.rosterPeriodId, input.selections)
    ),
  submitShift: protectedProcedure
    .input(z.object({ rosterPeriodId: idInput, ...shiftInput.shape }))
    .mutation(({ input, ctx }) =>
      rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        staffEditable(period, ctx.user);
        inPeriod(period, input.scheduledFor);
        const patch = rawSchedule(input, await tx.getSpecialHours(), false);
        const shifts = await tx.getShifts();
        checkCandidate(shifts, {
          ...input,
          kind: "duty",
          staffUserId: ctx.user.id,
          status: "pending",
        });
        const id = await tx.insertShift({
          ...patch,
          ...input,
          otherDesignation: patch.otherDesignation,
          rosterPeriodId: period.id,
          staffUserId: ctx.user.id,
          submittedById: ctx.user.id,
        });
        await auditShift(
          tx,
          ctx.user,
          id,
          "shift_submitted",
          "Staff submitted a fixed schedule entry.",
          null,
          patch
        );
        return { success: true, id };
      })
    ),
  managerAddShift: protectedProcedure
    .input(
      z.object({
        rosterPeriodId: idInput,
        staffUserId: idInput,
        ...shiftInput.shape,
      })
    )
    .mutation(({ input, ctx }) => {
      managerOnly(ctx.user.role);
      return rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        staffEditable(period, ctx.user, true);
        inPeriod(period, input.scheduledFor);
        const patch = rawSchedule(input, await tx.getSpecialHours(), true);
        checkCandidate(await tx.getShifts(), {
          ...input,
          kind: "duty",
          status: "pending",
        });
        const id = await tx.insertShift({
          ...input,
          ...patch,
          scheduledFor: input.scheduledFor,
          timeIn: input.timeIn,
          timeOut: input.timeOut,
          designation: input.designation,
          submittedById: ctx.user.id,
        });
        await auditShift(
          tx,
          ctx.user,
          id,
          "manager_shift_added",
          "Manager added a schedule entry awaiting approval.",
          null,
          patch
        );
        return { success: true, id };
      });
    }),
  managerAddSelection: protectedProcedure
    .input(
      z.object({
        rosterPeriodId: idInput,
        staffUserId: idInput,
        selection: selectionInput,
      })
    )
    .mutation(({ input, ctx }) => {
      managerOnly(ctx.user.role);
      return rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        staffEditable(period, ctx.user, true);
        inPeriod(period, input.selection.scheduledFor);
        const resolved = resolve(input.selection, await tx.getSpecialHours());
        checkCandidate(await tx.getShifts(), {
          ...resolved,
          staffUserId: input.staffUserId,
          status: "pending",
        });
        const id = await tx.insertShift({
          ...resolved,
          rosterPeriodId: period.id,
          staffUserId: input.staffUserId,
          submittedById: ctx.user.id,
        });
        await auditShift(
          tx,
          ctx.user,
          id,
          "manager_shift_added",
          `Manager selected ${resolved.label}.`,
          null,
          resolved
        );
        return { success: true, id };
      });
    }),
  updateShift: protectedProcedure
    .input(z.object({ id: idInput, ...shiftInput.shape }))
    .mutation(async ({ input, ctx }) => {
      const seed = await rosterMonthlyDb.getShift(input.id);
      if (!seed)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Schedule shift not found",
        });
      return rosterMonthlyDb.transaction(seed.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        const shifts = await tx.getShifts();
        const existing = requireShift(shifts, input.id);
        if (ctx.user.role !== "manager" && existing.staffUserId !== ctx.user.id)
          fail("You can only edit your own schedule", "FORBIDDEN");
        if (existing.status === "approved")
          fail(
            ctx.user.role === "manager"
              ? "Use the Manager override action to correct an approved shift with an audit reason"
              : "Approved shifts cannot be edited directly; submit an emergency change request",
            "FORBIDDEN"
          );
        if (existing.specialHoursReviewRequired)
          fail(
            "Manager must review this special-hours flag before direct editing"
          );
        staffEditable(period, ctx.user, true);
        inPeriod(period, input.scheduledFor);
        const patch = rawSchedule(
          input,
          await tx.getSpecialHours(),
          ctx.user.role === "manager"
        );
        checkCandidate(shifts, {
          ...input,
          id: existing.id,
          staffUserId: existing.staffUserId,
          kind: "duty",
          status: "pending",
        });
        await tx.updateShift(existing.id, { ...patch, ...pendingPatch() });
        await auditShift(
          tx,
          ctx.user,
          existing.id,
          ctx.user.role === "manager"
            ? "manager_shift_edited"
            : "staff_shift_edited",
          "Shift edited and returned to awaiting approval.",
          shiftSnapshot(existing),
          { ...patch, status: "pending" }
        );
        return { success: true };
      });
    }),
  overrideApprovedShift: protectedProcedure
    .input(z.object({ id: idInput, ...shiftInput.shape, reason: reasonInput }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const seed = await rosterMonthlyDb.getShift(input.id);
      if (!seed)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Schedule shift not found",
        });
      return rosterMonthlyDb.transaction(seed.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        if (period.status !== "open")
          fail("Only an open roster can be overridden");
        const shifts = await tx.getShifts();
        const existing = requireShift(shifts, input.id);
        if (existing.status !== "approved")
          fail(
            "Only an approved shift needs a manager override; use the regular review flow for pending shifts"
          );
        if (existing.specialHoursReviewRequired)
          fail(
            "Use the special-hours review action to resolve this flagged shift first"
          );
        inPeriod(period, input.scheduledFor);
        const patch = rawSchedule(input, await tx.getSpecialHours(), true);
        checkCandidate(shifts, {
          ...input,
          id: existing.id,
          staffUserId: existing.staffUserId,
          kind: "duty",
          status: "pending",
        });
        await tx.updateShift(existing.id, { ...patch, ...pendingPatch() });
        await auditShift(
          tx,
          ctx.user,
          existing.id,
          "manager_approval_overridden",
          `Manager override returned the shift to pending. Reason: ${input.reason}`,
          shiftSnapshot(existing),
          { ...patch, status: "pending" }
        );
        return { success: true };
      });
    }),
  requestChange: protectedProcedure
    .input(
      z.object({
        shiftId: idInput,
        selection: selectionInput,
        reason: reasonInput,
      })
    )
    .mutation(async ({ input, ctx }) => {
      const seed = await rosterMonthlyDb.getShift(input.shiftId);
      if (!seed)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Schedule shift not found",
        });
      return rosterMonthlyDb.transaction(seed.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        const existing = requireShift(await tx.getShifts(), input.shiftId);
        if (existing.staffUserId !== ctx.user.id && ctx.user.role !== "manager")
          fail(
            "You can only request changes to your own schedule",
            "FORBIDDEN"
          );
        if (dateKey(existing.scheduledFor) !== input.selection.scheduledFor)
          fail("An emergency change request must keep the original target day");
        if (input.selection.fixedShift === "leave")
          fail(
            "Emergency requests allow only fixed duty shifts or Day Off, not Leave"
          );
        inPeriod(period, input.selection.scheduledFor);
        const proposed = resolve(input.selection, await tx.getSpecialHours());
        const requests = await tx.getChangeRequests();
        if (
          requests.some(
            request =>
              request.rosterShiftId === existing.id &&
              request.status === "pending"
          )
        )
          fail(
            "A pending emergency change request already exists for this entry",
            "CONFLICT"
          );
        const id = await tx.insertRequest({
          rosterPeriodId: period.id,
          rosterShiftId: existing.id,
          requestedById: ctx.user.id,
          reason: input.reason,
          originalShift: JSON.stringify(shiftSnapshot(existing)),
          proposedShift: JSON.stringify(proposed),
          status: "pending",
        });
        await auditShift(
          tx,
          ctx.user,
          existing.id,
          "change_requested",
          `Emergency change request #${id}: ${input.reason}. Original schedule remains unchanged.`,
          shiftSnapshot(existing),
          proposed
        );
        return { success: true, id };
      });
    }),
  reviewChangeRequest: protectedProcedure
    .input(
      z.object({
        id: idInput,
        approved: z.boolean(),
        note: z.string().trim().max(500).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const seed = await rosterMonthlyDb.getRequest(input.id);
      if (!seed)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Emergency change request not found",
        });
      return rosterMonthlyDb.transaction(seed.rosterPeriodId, async tx => {
        mutablePeriod(tx);
        const request = (await tx.getChangeRequests()).find(
          row => row.id === input.id
        );
        if (!request || request.status !== "pending")
          fail(
            "Only a pending emergency change request can be reviewed",
            "CONFLICT"
          );
        const shifts = await tx.getShifts();
        const existing = requireShift(shifts, request.rosterShiftId);
        if (input.approved) {
          const original = valid(() => JSON.parse(request.originalShift));
          if (
            JSON.stringify(shiftSnapshot(existing)) !== JSON.stringify(original)
          )
            fail(
              "The original shift changed after this request was submitted; reject the stale request and submit a new one",
              "CONFLICT"
            );
          const proposed = valid(() =>
            JSON.parse(request.proposedShift)
          ) as ResolvedScheduleSelection;
          const selection = valid(() =>
            selectionInput.parse({
              ...proposed,
              designation:
                proposed.kind === "duty" ? proposed.designation : undefined,
              otherDesignation: proposed.otherDesignation ?? undefined,
            })
          );
          if (
            selection.fixedShift === "leave" ||
            selection.scheduledFor !== dateKey(existing.scheduledFor)
          )
            fail(
              "Emergency requests allow only fixed shifts or Day Off on the original day"
            );
          inPeriod(tx.period!, selection.scheduledFor);
          const current = resolve(selection, await tx.getSpecialHours());
          if (
            current.timeIn !== proposed.timeIn ||
            current.timeOut !== proposed.timeOut ||
            current.specialHoursId !== proposed.specialHoursId ||
            current.designation !== proposed.designation ||
            current.kind !== proposed.kind
          ) {
            fail(
              "Special hours changed after this request; reject the stale request and submit a new one",
              "CONFLICT"
            );
          }
          checkCandidate(shifts, {
            ...current,
            id: existing.id,
            staffUserId: existing.staffUserId,
            status: "approved",
          });
          const patch = {
            ...schedulePatch(current),
            ...reviewedPatch(true, ctx.user, input.note),
          };
          await tx.updateShift(existing.id, patch);
          await auditShift(
            tx,
            ctx.user,
            existing.id,
            "change_request_applied",
            `Manager approved emergency request #${request.id}. ${input.note ?? ""}`,
            shiftSnapshot(existing),
            { ...patch, status: "approved" }
          );
        }
        await tx.updateRequest(request.id, {
          status: input.approved ? "approved" : "rejected",
          reviewerNote: input.note || null,
          reviewedById: ctx.user.id,
          reviewedAt: new Date(),
        });
        await auditShift(
          tx,
          ctx.user,
          existing.id,
          input.approved
            ? "change_request_approved"
            : "change_request_rejected",
          `Emergency request #${request.id} ${input.approved ? "approved" : "rejected"}. ${input.note ?? ""}`,
          { status: "pending" },
          { status: input.approved ? "approved" : "rejected" }
        );
        return { success: true };
      });
    }),
  setSpecialHours: protectedProcedure
    .input(
      z.object({
        rosterPeriodId: idInput,
        scheduledFor: dateInput,
        fixedShift: z.enum(ROSTER_FIXED_SHIFT_CODES),
        designation: z
          .string()
          .refine(isDesignation, "Choose a valid designation")
          .optional(),
        timeIn: z.string(),
        timeOut: z.string(),
        note: reasonInput,
      })
    )
    .mutation(({ input, ctx }) => {
      managerOnly(ctx.user.role);
      return rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        inPeriod(period, input.scheduledFor);
        valid(() => validateShiftTimes(input.timeIn, input.timeOut));
        if (
          isSunday(input.scheduledFor) !==
          (input.fixedShift === "sunday_duty")
        )
          fail(
            "Sundays require sunday_duty; weekdays require a weekday fixed shift code"
          );
        if (input.fixedShift !== "sunday_duty" && input.designation) {
          const expected = availableShiftOptions(input.scheduledFor).find(
            option => option.value === input.fixedShift
          )?.designation;
          if (input.designation !== expected)
            fail(
              "Designation must match the selected fixed shift's designation"
            );
        }
        const beforeRules = await tx.getSpecialHours();
        const existing = beforeRules.find(
          rule =>
            dateKey(rule.scheduledFor) === input.scheduledFor &&
            rule.fixedShift === input.fixedShift &&
            (rule.designation ?? null) === (input.designation ?? null)
        );
        const id = await tx.saveSpecialHours(existing?.id, {
          ...input,
          designation: input.designation ?? null,
          createdById: existing?.createdById ?? ctx.user.id,
          updatedById: ctx.user.id,
        });
        const afterRules = [
          ...beforeRules.filter(rule => rule.id !== id),
          { ...input, id, designation: input.designation ?? null },
        ];
        let flagged = 0;
        for (const shift of await tx.getShifts()) {
          if (
            shift.kind !== "duty" ||
            shift.status === "rejected" ||
            dateKey(shift.scheduledFor) !== input.scheduledFor
          )
            continue;
          const code = inferFixedShift(shift, beforeRules);
          if (
            code !== input.fixedShift ||
            (input.designation && shift.designation !== input.designation)
          )
            continue;
          if (
            specialHoursFor(
              input.scheduledFor,
              code,
              shift.designation,
              afterRules
            )?.id !== id
          )
            continue;
          await tx.updateShift(shift.id, {
            specialHoursReviewRequired: true,
            fixedShift: code,
          });
          await auditShift(
            tx,
            ctx.user,
            shift.id,
            "special_hours_flagged",
            `Special hours rule #${id} changed; original shift hours retained for Manager review.`,
            shiftSnapshot(shift),
            {
              ...shiftSnapshot(shift),
              specialHoursReviewRequired: true,
              fixedShift: code,
            }
          );
          flagged++;
        }
        await tx.audit({
          rosterPeriodId: period.id,
          action: "special_hours_saved",
          details: `${input.note}; ${flagged} existing entries flagged.`,
          beforeValue: existing ? JSON.stringify(existing) : null,
          afterValue: JSON.stringify({ ...input, id }),
          performedById: ctx.user.id,
        });
        return { success: true, id, flagged, flaggedCount: flagged };
      });
    }),
  removeSpecialHours: protectedProcedure
    .input(z.object({ id: idInput }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const seed = await rosterMonthlyDb.getSpecialHoursRule(input.id);
      if (!seed)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Special hours rule not found",
        });
      return rosterMonthlyDb.transaction(seed.rosterPeriodId, async tx => {
        mutablePeriod(tx);
        const rules = await tx.getSpecialHours();
        const existing = rules.find(rule => rule.id === input.id);
        if (!existing)
          fail("Special hours rule was already removed", "CONFLICT");
        let flagged = 0;
        for (const shift of await tx.getShifts()) {
          if (
            shift.kind !== "duty" ||
            shift.status === "rejected" ||
            dateKey(shift.scheduledFor) !== dateKey(existing.scheduledFor)
          )
            continue;
          const code = inferFixedShift(shift, rules);
          if (
            code !== existing.fixedShift ||
            specialHoursFor(
              dateKey(shift.scheduledFor),
              code,
              shift.designation,
              rules
            )?.id !== existing.id
          )
            continue;
          await tx.updateShift(shift.id, {
            specialHoursReviewRequired: true,
            fixedShift: code,
          });
          await auditShift(
            tx,
            ctx.user,
            shift.id,
            "special_hours_flagged",
            `Special hours rule #${existing.id} removed; current hours retained pending Manager review.`,
            shiftSnapshot(shift),
            {
              ...shiftSnapshot(shift),
              specialHoursReviewRequired: true,
              fixedShift: code,
            }
          );
          flagged++;
        }
        await tx.deleteSpecialHours(existing.id);
        await tx.audit({
          rosterPeriodId: tx.period!.id,
          action: "special_hours_removed",
          details: `${flagged} existing entries flagged.`,
          beforeValue: JSON.stringify(existing),
          performedById: ctx.user.id,
        });
        return { success: true, flagged, flaggedCount: flagged };
      });
    }),
  resolveSpecialHoursReview: protectedProcedure
    .input(
      z.object({
        shiftId: idInput,
        applySpecial: z.boolean(),
        note: reasonInput,
      })
    )
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const seed = await rosterMonthlyDb.getShift(input.shiftId);
      if (!seed)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Schedule shift not found",
        });
      return rosterMonthlyDb.transaction(seed.rosterPeriodId, async tx => {
        mutablePeriod(tx);
        const shifts = await tx.getShifts();
        const existing = requireShift(shifts, input.shiftId);
        if (!existing.specialHoursReviewRequired)
          fail("This shift does not require special-hours review", "CONFLICT");
        let patch: MonthlyShiftPatch = { specialHoursReviewRequired: false };
        if (input.applySpecial) {
          const specials = await tx.getSpecialHours();
          const code = inferFixedShift(existing, specials);
          if (!code || existing.kind !== "duty")
            fail(
              "Manager must choose a valid fixed duty shift before applying special hours"
            );
          const resolved = resolve(
            {
              scheduledFor: dateKey(existing.scheduledFor),
              fixedShift: code,
              designation: existing.designation,
              otherDesignation: existing.otherDesignation ?? undefined,
            },
            specials
          );
          checkCandidate(shifts, {
            ...resolved,
            id: existing.id,
            staffUserId: existing.staffUserId,
            status: "approved",
          });
          patch = {
            ...schedulePatch(resolved),
            ...reviewedPatch(true, ctx.user, input.note),
          };
        }
        await tx.updateShift(existing.id, patch);
        await auditShift(
          tx,
          ctx.user,
          existing.id,
          input.applySpecial ? "special_hours_applied" : "special_hours_kept",
          `Manager ${input.applySpecial ? "applied current special/regular hours and approved the shift" : "kept original hours and cleared the flag"}. Reason: ${input.note}`,
          shiftSnapshot(existing),
          { ...shiftSnapshot(existing), ...patch }
        );
        return { success: true };
      });
    }),
  reviewShifts: protectedProcedure
    .input(
      z.object({
        rosterPeriodId: idInput,
        shiftIds: z.array(idInput).min(1).max(100),
        approved: z.boolean(),
        note: z.string().trim().max(500).optional(),
      })
    )
    .mutation(({ input, ctx }) => {
      managerOnly(ctx.user.role);
      if (!input.approved && !input.note)
        fail("Enter one common reason when rejecting selected schedule shifts");
      return rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        if (period.status !== "open")
          fail("Only an open roster can be reviewed");
        const shifts = await tx.getShifts();
        const selected = Array.from(new Set(input.shiftIds)).map(id =>
          requireShift(shifts, id)
        );
        if (selected.some(shift => shift.status !== "pending"))
          fail("Only pending schedule entries can be reviewed", "CONFLICT");
        if (selected.some(shift => shift.specialHoursReviewRequired))
          fail(
            "Resolve special-hours flags using the Manager special-hours review action first"
          );
        for (const existing of selected) {
          if (input.approved)
            checkCandidate(shifts, { ...existing, status: "approved" });
          const patch = reviewedPatch(input.approved, ctx.user, input.note);
          await tx.updateShift(existing.id, patch);
          await auditShift(
            tx,
            ctx.user,
            existing.id,
            input.approved ? "shift_approved" : "shift_rejected",
            input.approved
              ? "Manager approved schedule entry."
              : `Manager rejected schedule entry: ${input.note}`,
            shiftSnapshot(existing),
            { ...shiftSnapshot(existing), ...patch }
          );
        }
        return { success: true, reviewed: selected.length };
      });
    }),
  setStaffEditLock: protectedProcedure
    .input(z.object({ rosterPeriodId: idInput, locked: z.boolean() }))
    .mutation(({ input, ctx }) => {
      managerOnly(ctx.user.role);
      return rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        if (period.status !== "open")
          fail("Only an open roster can have staff editing locked or unlocked");
        const wasLocked = Boolean(period.staffEditsLocked);
        if (wasLocked === input.locked)
          return { success: true, locked: input.locked, unchanged: true };
        await tx.updatePeriod({ staffEditsLocked: input.locked });
        await tx.audit({
          rosterPeriodId: period.id,
          action: input.locked
            ? "staff_editing_locked"
            : "staff_editing_unlocked",
          details: input.locked
            ? "Manager locked direct staff input. Emergency requests remain available."
            : "Manager reopened direct staff input.",
          beforeValue: JSON.stringify({ staffEditsLocked: wasLocked }),
          afterValue: JSON.stringify({ staffEditsLocked: input.locked }),
          performedById: ctx.user.id,
        });
        return { success: true, locked: input.locked, unchanged: false };
      });
    }),
  finalizePeriod: protectedProcedure
    .input(z.object({ rosterPeriodId: idInput }))
    .mutation(({ input, ctx }) => {
      managerOnly(ctx.user.role);
      return rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        const shifts = await tx.getShifts();
        if (shifts.some(shift => shift.specialHoursReviewRequired))
          fail(
            "Resolve every special-hours review flag before finalizing this roster"
          );
        if (
          (await tx.getChangeRequests()).some(
            request => request.status === "pending"
          )
        )
          fail(
            "Review every pending emergency change request before finalizing this roster"
          );
        if (!canFinalizeRoster(period.status, shifts))
          fail("Review every submitted shift before finalizing this roster");
        await tx.updatePeriod({
          status: "finalized",
          finalizedById: ctx.user.id,
          finalizedAt: new Date(),
        });
        await tx.audit({
          rosterPeriodId: period.id,
          action: "period_finalized",
          details:
            "Manager finalized calendar-month roster for clean DTR export.",
          performedById: ctx.user.id,
        });
        return { success: true };
      });
    }),
  reopenFinalizedPeriod: protectedProcedure
    .input(z.object({ rosterPeriodId: idInput }))
    .mutation(({ input, ctx }) => {
      managerOnly(ctx.user.role);
      return rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = mutablePeriod(tx);
        if (period.status !== "finalized")
          fail("Only a finalized roster can be reopened for staff input");
        const patch = {
          status: "open" as const,
          staffEditsLocked: false,
          finalizedById: null,
          finalizedAt: null,
        };
        await tx.updatePeriod(patch);
        await tx.audit({
          rosterPeriodId: period.id,
          action: "period_reopened",
          details:
            "Manager reopened the finalized roster and unlocked direct staff input.",
          beforeValue: JSON.stringify({
            status: period.status,
            staffEditsLocked: period.staffEditsLocked,
            finalizedAt: period.finalizedAt,
          }),
          afterValue: JSON.stringify(patch),
          performedById: ctx.user.id,
        });
        return { success: true };
      });
    }),
  exportDtrSchedule: protectedProcedure
    .input(z.object({ rosterPeriodId: idInput }))
    .mutation(({ input, ctx }) => {
      if (ctx.user.role !== "manager" && ctx.user.role !== "head_chef")
        fail("Only Manager or Head Chef can export DTR schedules", "FORBIDDEN");
      return rosterMonthlyDb.transaction(input.rosterPeriodId, async tx => {
        const period = requirePeriod(tx.period, ctx.user.role);
        const shifts = await tx.getShifts();
        if (
          shifts.some(
            shift =>
              shift.status === "approved" && shift.specialHoursReviewRequired
          )
        )
          fail(
            "Approved shifts with unresolved special-hours flags cannot be exported"
          );
        // Joined names come from the same transaction's locked roster state.
        const detail = await rosterMonthlyDb.detail(period.id);
        const names = new Map(
          detail.shifts.map(shift => [shift.id, shift.staffName])
        );
        const dtrRows = approvedPayrollRows(
          shifts.map(shift => ({
            ...shift,
            staffName: names.get(shift.id) ?? null,
          }))
        );
        if (!dtrRows.length)
          fail("Approve at least one shift before exporting the DTR schedule");
        await tx.audit({
          rosterPeriodId: period.id,
          action: "dtr_schedule_exported",
          details:
            "Approved clean DTR schedule exported without approval status or calculated hours.",
          performedById: ctx.user.id,
        });
        return { rosterLabel: period.label, dtrRows };
      });
    }),
  /**
   * Clean DTR export for any date range (e.g. payroll cutoffs that cross
   * months). Approved entries only; same columns as the monthly export.
   */
  exportDtrRange: protectedProcedure
    .input(z.object({ startDate: dateInput, endDate: dateInput }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager" && ctx.user.role !== "head_chef")
        fail("Only Manager or Head Chef can export DTR schedules", "FORBIDDEN");
      if (input.startDate > input.endDate)
        fail("The start date must be on or before the end date");
      const days =
        (Date.parse(`${input.endDate}T00:00:00Z`) -
          Date.parse(`${input.startDate}T00:00:00Z`)) /
          86_400_000 +
        1;
      if (days > 62) fail("Choose a range of up to 62 days");
      const shifts = await rosterMonthlyDb.shiftsInRange(
        input.startDate,
        input.endDate,
        ctx.user.role === "manager"
      );
      if (
        shifts.some(
          shift =>
            shift.status === "approved" && shift.specialHoursReviewRequired
        )
      )
        fail(
          "Approved shifts with unresolved special-hours flags cannot be exported. Resolve them first."
        );
      const dtrRows = approvedPayrollRows(shifts);
      if (!dtrRows.length)
        fail("There are no approved schedule entries in that date range");
      const periodIds = Array.from(new Set(shifts.map(shift => shift.rosterPeriodId)));
      for (const rosterPeriodId of periodIds)
        await rosterMonthlyDb.recordAudit({
          rosterPeriodId,
          action: "dtr_schedule_exported",
          details: `Approved clean DTR schedule exported for ${input.startDate} to ${input.endDate}.`,
          performedById: ctx.user.id,
        });
      return { rosterLabel: `DTR ${input.startDate} to ${input.endDate}`, dtrRows };
    }),
  updateCoverageRule: protectedProcedure
    .input(
      z.object({
        designation: z.enum(ROSTER_DESIGNATIONS),
        minimumStaff: z.number().int().min(0).max(20),
        maximumStaff: z.number().int().min(0).max(20),
      })
    )
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      if (!isValidCoverageRule(input.minimumStaff, input.maximumStaff))
        fail("Maximum coverage must be at least the minimum coverage");
      await upsertRosterCoverageRule({ ...input, updatedById: ctx.user.id });
      return { success: true };
    }),
});
