import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  createLabStudentPromoClaim,
  getLabStudentPromoClaimAuditEvents,
  getLabStudentPromoClaimByNormalizedSlip,
  getLabStudentPromoClaims,
  getLabStudentPromoDashboard,
  getLabStudentPromoSchoolSuggestions,
  getLabStudentPromoSettings,
  updateLabStudentPromoClaim,
  updateLabStudentPromoSettings,
  voidLabStudentPromoClaim,
  writeAuditLog,
} from "../db";
import { protectedProcedure, router } from "../_core/trpc";
import { managerPromoAccess, normalizeSlipNumber, staffPromoAccess, validatePromoClaim, validatePromoSettings } from "../../shared/labStudentPromo";

const claimInput = z.object({
  slipNumber: z.string().max(128),
  studentInitials: z.string().max(32),
  slipDate: z.string(),
  slipAmount: z.coerce.number(),
  school: z.string().max(255),
  cafeReceiptNumber: z.string().max(128),
});

const filtersInput = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  school: z.string().max(255).optional(),
  staffUserId: z.number().int().positive().optional(),
  search: z.string().max(128).optional(),
  status: z.enum(["active", "voided", "all"]).optional(),
});

function requireCounterAccess(role: string) {
  if (!staffPromoAccess(role)) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to the Lab Student Promo counter." });
}

function requireManager(role: string) {
  if (!managerPromoAccess(role)) throw new TRPCError({ code: "FORBIDDEN", message: "Only Manager can manage Lab Student Promo records and settings." });
}

function duplicateSlipError(error: unknown) {
  const detail = error instanceof Error ? error.message : String(error);
  return detail.includes("Duplicate entry") || detail.includes("ER_DUP_ENTRY") || detail.includes("normalizedSlipNumber");
}

export const labStudentPromoRouter = router({
  getSettings: protectedProcedure.query(async ({ ctx }) => {
    requireCounterAccess(ctx.user.role);
    return getLabStudentPromoSettings();
  }),

  checkSlip: protectedProcedure
    .input(z.object({ slipNumber: z.string().min(1).max(128) }))
    .query(async ({ input, ctx }) => {
      requireCounterAccess(ctx.user.role);
      const normalizedSlipNumber = normalizeSlipNumber(input.slipNumber);
      if (!normalizedSlipNumber) throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a transaction slip #." });
      const claim = await getLabStudentPromoClaimByNormalizedSlip(normalizedSlipNumber);
      if (!claim) return { claimed: false, claim: null };
      return {
        claimed: true,
        claim: {
          id: claim.id,
          status: claim.status,
          claimedAt: claim.claimedAt,
          claimedByName: claim.claimedByName ?? "Unknown staff",
          voidedAt: claim.voidedAt,
        },
      };
    }),

  createClaim: protectedProcedure
    .input(claimInput)
    .mutation(async ({ input, ctx }) => {
      requireCounterAccess(ctx.user.role);
      const settings = await getLabStudentPromoSettings();
      let validated: ReturnType<typeof validatePromoClaim>;
      try {
        validated = validatePromoClaim(input, settings);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Promo claim is not eligible." });
      }
      const existing = await getLabStudentPromoClaimByNormalizedSlip(validated.normalizedSlipNumber);
      if (existing) throw new TRPCError({ code: "CONFLICT", message: "This transaction slip has already been claimed. Decline politely." });
      try {
        const id = await createLabStudentPromoClaim({ ...validated, discountAmount: Number(settings.discountAmount), claimedById: ctx.user.id });
        return { success: true, id, discountAmount: settings.discountAmount };
      } catch (error) {
        if (duplicateSlipError(error)) throw new TRPCError({ code: "CONFLICT", message: "This transaction slip was just claimed by another staff member. Decline politely." });
        throw error;
      }
    }),

  getSchoolSuggestions: protectedProcedure.query(async ({ ctx }) => {
    requireCounterAccess(ctx.user.role);
    return getLabStudentPromoSchoolSuggestions();
  }),

  listClaims: protectedProcedure
    .input(filtersInput)
    .query(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      return getLabStudentPromoClaims(input);
    }),

  dashboard: protectedProcedure
    .input(filtersInput)
    .query(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      return getLabStudentPromoDashboard(input);
    }),

  exportClaims: protectedProcedure
    .input(filtersInput)
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      const rows = await getLabStudentPromoClaims({ ...input, limit: 5000 });
      await writeAuditLog({
        action: "create",
        entityType: "lab_student_promo_export",
        entityName: "Lab Student Promo claims",
        details: `Exported ${rows.length} Lab Student Promo claim record(s).`,
        afterValue: JSON.stringify(input),
        performedById: ctx.user.id,
      });
      return rows;
    }),

  editClaim: protectedProcedure
    .input(claimInput.extend({ id: z.number().int().positive(), reason: z.string().min(1).max(500) }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      const settings = await getLabStudentPromoSettings();
      let validated: ReturnType<typeof validatePromoClaim>;
      try {
        validated = validatePromoClaim(input, settings, { enforcePromoWindow: false, ignoreSlipAge: true });
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Promo claim cannot be updated." });
      }
      try {
        await updateLabStudentPromoClaim({ ...validated, id: input.id, reason: input.reason.trim(), performedById: ctx.user.id });
        return { success: true };
      } catch (error) {
        if (duplicateSlipError(error)) throw new TRPCError({ code: "CONFLICT", message: "Another claim already uses this transaction slip #." });
        throw error;
      }
    }),

  voidClaim: protectedProcedure
    .input(z.object({ id: z.number().int().positive(), reason: z.string().min(1).max(500) }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      await voidLabStudentPromoClaim({ id: input.id, reason: input.reason.trim(), performedById: ctx.user.id });
      return { success: true };
    }),

  getClaimAudit: protectedProcedure
    .input(z.object({ claimId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      return getLabStudentPromoClaimAuditEvents(input.claimId);
    }),

  updateSettings: protectedProcedure
    .input(z.object({
      promoStartDate: z.string(),
      promoEndDate: z.string(),
      discountAmount: z.coerce.number(),
      minimumSlipAmount: z.coerce.number(),
      validityDays: z.coerce.number().int(),
    }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      let validated: ReturnType<typeof validatePromoSettings>;
      try {
        validated = validatePromoSettings(input);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Invalid promo settings." });
      }
      const updated = await updateLabStudentPromoSettings({ ...validated, updatedById: ctx.user.id });
      await writeAuditLog({
        action: "update",
        entityType: "lab_student_promo_settings",
        entityId: updated.id,
        entityName: "Lab Student Promo settings",
        details: "Manager updated Lab Student Promo dates or eligibility settings.",
        afterValue: JSON.stringify(validated),
        performedById: ctx.user.id,
      });
      return updated;
    }),
});
