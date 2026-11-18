import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  createRosterPeriod,
  createRosterShift,
  createRosterShiftsBatch,
  getApprovedRosterUsers,
  getRosterCoverageRules,
  getRosterDetail,
  getRosterPeriodById,
  getRosterPeriods,
  getRosterShiftById,
  reviewRosterShifts,
  updateRosterPeriod,
  updateRosterShift,
  upsertRosterCoverageRule,
  writeRosterAuditEvent,
} from "../db";
import { protectedProcedure, router } from "../_core/trpc";
import {
  approvedPayrollRows,
  canFinalizeRoster,
  canStaffEditShift,
  dateKey,
  dateWithinInclusive,
  ensureValidRosterShift,
  findPersonalShiftConflicts,
  isFixedRosterShiftValues,
  isSunday,
  ROSTER_FIXED_SHIFT_CODES,
  isValidCoverageRule,
  ROSTER_DESIGNATIONS,
  resolveFixedRosterShiftSelections,
  validateRosterPeriod,
} from "../../shared/rosterRules";

const shiftInput = z.object({
  scheduledFor: z.string(),
  timeIn: z.string(),
  timeOut: z.string(),
  designation: z.enum(ROSTER_DESIGNATIONS),
  otherDesignation: z.string().max(100).optional(),
});

const fixedShiftSelectionInput = z.object({
  scheduledFor: z.string(),
  fixedShift: z.enum(ROSTER_FIXED_SHIFT_CODES),
  designation: z.enum(ROSTER_DESIGNATIONS).optional(),
  otherDesignation: z.string().max(100).optional(),
});

function managerOnly(role: string) {
  if (role !== "manager") throw new TRPCError({ code: "FORBIDDEN", message: "Only Manager can manage roster periods and approvals" });
}

function dtrExportOnly(role: string) {
  if (role !== "manager" && role !== "head_chef") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Only Manager or Head Chef can export DTR schedules" });
  }
}

export const rosterRouter = router({
  listPeriods: protectedProcedure.query(() => getRosterPeriods()),

  detail: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number() }))
    .query(async ({ input }) => {
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      const detail = await getRosterDetail(input.rosterPeriodId);
      return { period, ...detail };
    }),

  exportDtrSchedule: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      dtrExportOnly(ctx.user.role);
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });

      const detail = await getRosterDetail(period.id);
      const dtrRows = approvedPayrollRows(detail.shifts);
      if (dtrRows.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Approve at least one shift before exporting the DTR schedule" });
      }

      await writeRosterAuditEvent({
        rosterPeriodId: period.id,
        action: "dtr_schedule_exported",
        details: "Approved DTR schedule workbook exported without approval status or calculated hours.",
        performedById: ctx.user.id,
      });

      return {
        rosterLabel: period.label,
        dtrRows,
      };
    }),

  listCoverageRules: protectedProcedure.query(() => getRosterCoverageRules()),

  listStaff: protectedProcedure.query(async ({ ctx }) => {
    managerOnly(ctx.user.role);
    return getApprovedRosterUsers();
  }),

  createPeriod: protectedProcedure
    .input(z.object({
      label: z.string().min(1).max(128),
      startDate: z.string(),
      endDate: z.string(),
    }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      try {
        validateRosterPeriod(input.startDate, input.endDate);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Invalid roster period" });
      }
      const id = await createRosterPeriod({ ...input, label: input.label.trim(), createdById: ctx.user.id });
      return { success: true, id };
    }),

  submitShift: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number(), ...shiftInput.shape }))
    .mutation(async ({ input, ctx }) => {
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      const startDate = dateKey(period.startDate);
      const endDate = dateKey(period.endDate);
      if (period.staffEditsLocked) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Staff schedule editing is currently locked by the manager for this roster period" });
      }
      if (period.status !== "open") throw new TRPCError({ code: "FORBIDDEN", message: "Staff schedule submissions are closed for this roster period" });
      if (!dateWithinInclusive(input.scheduledFor, startDate, endDate)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The shift date must fall inside the selected 15-day roster period" });
      }
      try {
        ensureValidRosterShift(input);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Invalid shift" });
      }
      if (!isFixedRosterShiftValues(input)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Staff schedules must use a fixed shift. Choose Sunday Duty for Sunday schedules." });
      }
      const detail = await getRosterDetail(period.id);
      const hasExistingSundayDuty = detail.shifts.some((shift) => shift.staffUserId === ctx.user.id && shift.status !== "rejected" && isSunday(shift.scheduledFor));
      if (!hasExistingSundayDuty && !isSunday(input.scheduledFor)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Select Sunday Duty first. Sunday duty is 12:00 NN – 9:30 PM and requires your designation." });
      }
      const candidate = { ...input, staffUserId: ctx.user.id, status: "pending" as const };
      const conflicts = findPersonalShiftConflicts([
        ...detail.shifts.map((shift) => ({ ...shift, scheduledFor: dateKey(shift.scheduledFor), status: shift.status })),
        candidate,
      ]);
      if (conflicts.length > 0) {
        throw new TRPCError({ code: "CONFLICT", message: "This shift overlaps another shift already scheduled for you" });
      }
      const id = await createRosterShift({ ...input, staffUserId: ctx.user.id, submittedById: ctx.user.id, otherDesignation: input.otherDesignation?.trim() || null });
      return { success: true, id };
    }),

  submitFixedShifts: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number(), selections: z.array(fixedShiftSelectionInput).min(1).max(3) }))
    .mutation(async ({ input, ctx }) => {
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      if (period.staffEditsLocked) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Staff schedule editing is currently locked by the manager for this roster period" });
      }
      if (period.status !== "open") throw new TRPCError({ code: "FORBIDDEN", message: "Staff schedule submissions are closed for this roster period" });
      let resolved: ReturnType<typeof resolveFixedRosterShiftSelections>;
      try {
        resolved = resolveFixedRosterShiftSelections(input.selections);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Choose valid fixed shifts." });
      }
      const startDate = dateKey(period.startDate);
      const endDate = dateKey(period.endDate);
      if (resolved.some((shift) => !dateWithinInclusive(shift.scheduledFor, startDate, endDate))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Every selected date must fall inside the selected 15-day roster period" });
      }
      const detail = await getRosterDetail(period.id);
      const hasExistingSundayDuty = detail.shifts.some((shift) => shift.staffUserId === ctx.user.id && shift.status !== "rejected" && isSunday(shift.scheduledFor));
      const hasSelectedSundayDuty = resolved.some((shift) => isSunday(shift.scheduledFor));
      if (!hasExistingSundayDuty && !hasSelectedSundayDuty) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Include one Sunday Duty selection. Sunday duty is 12:00 NN – 9:30 PM; choose your designation in the picker." });
      }
      const candidates = resolved.map((shift) => ({ ...shift, staffUserId: ctx.user.id, status: "pending" as const }));
      const conflicts = findPersonalShiftConflicts([
        ...detail.shifts.map((shift) => ({ ...shift, scheduledFor: dateKey(shift.scheduledFor), status: shift.status })),
        ...candidates,
      ]);
      if (conflicts.length > 0) {
        throw new TRPCError({ code: "CONFLICT", message: "One or more selected shifts overlap another shift already scheduled for you" });
      }
      const ids = await createRosterShiftsBatch(resolved.map((shift) => ({
        ...shift,
        rosterPeriodId: period.id,
        staffUserId: ctx.user.id,
        submittedById: ctx.user.id,
      })));
      return { success: true, ids };
    }),

  managerAddShift: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number(), staffUserId: z.number(), ...shiftInput.shape }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      if (period.status !== "open") throw new TRPCError({ code: "BAD_REQUEST", message: "Only open rosters can be changed" });
      if (!dateWithinInclusive(input.scheduledFor, dateKey(period.startDate), dateKey(period.endDate))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The shift date must fall inside the roster period" });
      }
      try {
        ensureValidRosterShift(input);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Invalid shift" });
      }
      const detail = await getRosterDetail(period.id);
      const conflicts = findPersonalShiftConflicts([
        ...detail.shifts.map((shift) => ({ ...shift, scheduledFor: dateKey(shift.scheduledFor), status: shift.status })),
        { ...input, staffUserId: input.staffUserId, status: "pending" as const },
      ]);
      if (conflicts.length > 0) throw new TRPCError({ code: "CONFLICT", message: "This staff member already has an overlapping shift" });
      const id = await createRosterShift({ ...input, submittedById: ctx.user.id, otherDesignation: input.otherDesignation?.trim() || null });
      await writeRosterAuditEvent({
        rosterPeriodId: period.id,
        rosterShiftId: id,
        action: "manager_shift_added",
        details: "Manager added a shift on behalf of staff; it is awaiting manager approval.",
        performedById: ctx.user.id,
      });
      return { success: true, id };
    }),

  updateShift: protectedProcedure
    .input(z.object({ id: z.number(), ...shiftInput.shape }))
    .mutation(async ({ input, ctx }) => {
      const existing = await getRosterShiftById(input.id);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Schedule shift not found" });
      const period = await getRosterPeriodById(existing.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      if (ctx.user.role === "manager" && existing.status === "approved") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Use the Manager override action to correct an approved shift with an audit reason" });
      }
      if (ctx.user.role !== "manager" && period.staffEditsLocked) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Staff schedule editing is currently locked by the manager for this roster period" });
      }
      if (!canStaffEditShift(period.status, existing.staffUserId, ctx.user.id, ctx.user.role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "This shift can no longer be changed by staff" });
      }
      if (!dateWithinInclusive(input.scheduledFor, dateKey(period.startDate), dateKey(period.endDate))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The shift date must fall inside the roster period" });
      }
      if (ctx.user.role !== "manager" && !isFixedRosterShiftValues(input)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Staff schedules must use the fixed shift picker. Choose Sunday Duty for Sunday schedules." });
      }
      try {
        ensureValidRosterShift(input);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Invalid shift" });
      }
      const detail = await getRosterDetail(period.id);
      const removingOnlySundayDuty = ctx.user.role !== "manager"
        && isSunday(existing.scheduledFor)
        && !isSunday(input.scheduledFor)
        && !detail.shifts.some((shift) => shift.id !== existing.id && shift.staffUserId === existing.staffUserId && shift.status !== "rejected" && isSunday(shift.scheduledFor));
      if (removingOnlySundayDuty) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Keep a Sunday Duty selection in this roster before moving this shift to another day." });
      }
      const candidate = { ...input, id: existing.id, staffUserId: existing.staffUserId, status: "pending" as const };
      const conflicts = findPersonalShiftConflicts([
        ...detail.shifts.filter((shift) => shift.id !== existing.id).map((shift) => ({ ...shift, scheduledFor: dateKey(shift.scheduledFor), status: shift.status })),
        candidate,
      ]);
      if (conflicts.length > 0) throw new TRPCError({ code: "CONFLICT", message: "This change would overlap the staff member's existing shift" });
      await updateRosterShift(existing.id, {
        ...input,
        otherDesignation: input.otherDesignation?.trim() || null,
        status: "pending",
        reviewedById: null,
        reviewedAt: null,
        reviewerNote: null,
      });
      await writeRosterAuditEvent({
        rosterPeriodId: period.id,
        rosterShiftId: existing.id,
        action: ctx.user.role === "manager" ? "manager_shift_edited" : "staff_shift_edited",
        details: "Shift edited and returned to awaiting approval.",
        beforeValue: JSON.stringify(existing),
        afterValue: JSON.stringify(input),
        performedById: ctx.user.id,
      });
      return { success: true };
    }),

  setStaffEditLock: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number(), locked: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      if (period.status !== "open") throw new TRPCError({ code: "BAD_REQUEST", message: "Only an open roster can have staff editing locked or unlocked" });
      const wasLocked = Boolean(period.staffEditsLocked);
      if (wasLocked === input.locked) return { success: true, locked: input.locked, unchanged: true };
      await updateRosterPeriod(period.id, { staffEditsLocked: input.locked });
      await writeRosterAuditEvent({
        rosterPeriodId: period.id,
        action: input.locked ? "staff_editing_locked" : "staff_editing_unlocked",
        details: input.locked
          ? "Manager locked staff schedule adding and editing. Manager adjustments remain available."
          : "Manager reopened staff schedule adding and editing.",
        beforeValue: JSON.stringify({ staffEditsLocked: wasLocked }),
        afterValue: JSON.stringify({ staffEditsLocked: input.locked }),
        performedById: ctx.user.id,
      });
      return { success: true, locked: input.locked, unchanged: false };
    }),

  overrideApprovedShift: protectedProcedure
    .input(z.object({ id: z.number(), ...shiftInput.shape, reason: z.string().min(1).max(500) }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const existing = await getRosterShiftById(input.id);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Schedule shift not found" });
      if (existing.status !== "approved") throw new TRPCError({ code: "BAD_REQUEST", message: "Only an approved shift needs a manager override; use the regular review flow for pending shifts" });
      const period = await getRosterPeriodById(existing.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      if (period.status !== "open") throw new TRPCError({ code: "BAD_REQUEST", message: "Only an open roster can be overridden" });
      if (!dateWithinInclusive(input.scheduledFor, dateKey(period.startDate), dateKey(period.endDate))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The shift date must fall inside the roster period" });
      }
      try {
        ensureValidRosterShift(input);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Invalid shift" });
      }
      const detail = await getRosterDetail(period.id);
      const candidate = { ...input, id: existing.id, staffUserId: existing.staffUserId, status: "pending" as const };
      const conflicts = findPersonalShiftConflicts([
        ...detail.shifts.filter((shift) => shift.id !== existing.id).map((shift) => ({ ...shift, scheduledFor: dateKey(shift.scheduledFor), status: shift.status })),
        candidate,
      ]);
      if (conflicts.length > 0) throw new TRPCError({ code: "CONFLICT", message: "This override would overlap the staff member's existing shift" });
      await updateRosterShift(existing.id, {
        scheduledFor: input.scheduledFor,
        timeIn: input.timeIn,
        timeOut: input.timeOut,
        designation: input.designation,
        otherDesignation: input.otherDesignation?.trim() || null,
        status: "pending",
        reviewedById: null,
        reviewedAt: null,
        reviewerNote: null,
      });
      await writeRosterAuditEvent({
        rosterPeriodId: period.id,
        rosterShiftId: existing.id,
        action: "manager_approval_overridden",
        details: `Manager overrode an approved shift and returned it to awaiting approval. Reason: ${input.reason.trim()}`,
        beforeValue: JSON.stringify(existing),
        afterValue: JSON.stringify({ ...input, status: "pending" }),
        performedById: ctx.user.id,
      });
      return { success: true };
    }),

  reviewShifts: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number(), shiftIds: z.array(z.number()).min(1).max(100), approved: z.boolean(), note: z.string().max(500).optional() }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      if (!input.approved && !input.note?.trim()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Enter one common reason when rejecting selected schedule shifts" });
      }
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period || period.status !== "open") throw new TRPCError({ code: "BAD_REQUEST", message: "Only an open roster can be reviewed" });
      const reviewed = await reviewRosterShifts({ ...input, reviewerId: ctx.user.id, note: input.note?.trim() || undefined });
      return { success: true, reviewed };
    }),

  finalizePeriod: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      const detail = await getRosterDetail(period.id);
      const shifts = detail.shifts.map((shift) => ({ ...shift, scheduledFor: dateKey(shift.scheduledFor), status: shift.status }));
      if (!canFinalizeRoster(period.status, shifts)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Review every submitted shift before finalizing this roster" });
      }
      await updateRosterPeriod(period.id, { status: "finalized", finalizedById: ctx.user.id, finalizedAt: new Date() });
      await writeRosterAuditEvent({
        rosterPeriodId: period.id,
        action: "period_finalized",
        details: "Manager finalized roster for payroll export.",
        performedById: ctx.user.id,
      });
      return { success: true };
    }),

  reopenFinalizedPeriod: protectedProcedure
    .input(z.object({ rosterPeriodId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      const period = await getRosterPeriodById(input.rosterPeriodId);
      if (!period) throw new TRPCError({ code: "NOT_FOUND", message: "Roster period not found" });
      if (period.status !== "finalized") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Only a finalized roster can be reopened for staff input" });
      }
      await updateRosterPeriod(period.id, { status: "open", staffEditsLocked: false, finalizedById: null, finalizedAt: null });
      await writeRosterAuditEvent({
        rosterPeriodId: period.id,
        action: "period_reopened",
        details: "Manager reopened the finalized roster and unlocked staff schedule input. Re-finalize after the remaining changes are reviewed.",
        beforeValue: JSON.stringify({ status: "finalized", staffEditsLocked: Boolean(period.staffEditsLocked), finalizedAt: period.finalizedAt }),
        afterValue: JSON.stringify({ status: "open", staffEditsLocked: false, finalizedAt: null }),
        performedById: ctx.user.id,
      });
      return { success: true };
    }),

  updateCoverageRule: protectedProcedure
    .input(z.object({ designation: z.enum(ROSTER_DESIGNATIONS), minimumStaff: z.number().int().min(0).max(20), maximumStaff: z.number().int().min(0).max(20) }))
    .mutation(async ({ input, ctx }) => {
      managerOnly(ctx.user.role);
      if (!isValidCoverageRule(input.minimumStaff, input.maximumStaff)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Maximum coverage must be at least the minimum coverage" });
      }
      await upsertRosterCoverageRule({ ...input, updatedById: ctx.user.id });
      return { success: true };
    }),
});
