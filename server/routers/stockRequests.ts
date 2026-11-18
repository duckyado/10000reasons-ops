import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createStockRequest, getStockRequests, reRequestStock, reviewStockRequests } from "../db";
import { protectedProcedure, router } from "../_core/trpc";

export const stockRequestsRouter = router({
  list: protectedProcedure
    .input(
      z.object({
        status: z.string().optional(),
        myOnly: z.boolean().optional(),
      })
    )
    .query(async ({ input, ctx }) => {
      const filters: { status?: string; submittedById?: number } = {};
      if (input.status) filters.status = input.status;
      if (input.myOnly) filters.submittedById = ctx.user.id;
      return getStockRequests(filters);
    }),

  submit: protectedProcedure
    .input(
      z.object({
        itemName: z.string().min(1),
        quantityNeeded: z.string(),
        unit: z.string().min(1),
        quantityRemaining: z.string().optional(),
        remainingUnit: z.string().optional(),
        remarks: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      await createStockRequest({ ...input, remainingUnit: input.remainingUnit ?? input.unit, submittedById: ctx.user.id } as any);
      return { success: true };
    }),

  chefReview: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        approved: z.boolean(),
        remarks: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "head_chef") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only Head Chef can use the Chef review stage" });
      }
      if (!input.approved && !input.remarks?.trim()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Please provide a reason when rejecting a request" });
      }
      const result = await reviewStockRequests({ ids: [input.id], approved: input.approved, reviewerId: ctx.user.id, reviewerRole: "head_chef", remarks: input.remarks });
      return { success: true, ...result };
    }),

  managerReview: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        approved: z.boolean(),
        remarks: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only Manager can do final approval" });
      }
      if (!input.approved && !input.remarks?.trim()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Please provide a reason when rejecting a request" });
      }
      const result = await reviewStockRequests({ ids: [input.id], approved: input.approved, reviewerId: ctx.user.id, reviewerRole: "manager", remarks: input.remarks });
      return { success: true, ...result };
    }),

  bulkReview: protectedProcedure
    .input(z.object({
      ids: z.array(z.number()).min(1).max(100),
      approved: z.boolean(),
      remarks: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "head_chef" && ctx.user.role !== "manager") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only Head Chef or Manager can review stock requests" });
      }
      if (!input.approved && !input.remarks?.trim()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Enter one common rejection reason for the selected requests" });
      }
      const result = await reviewStockRequests({
        ids: input.ids,
        approved: input.approved,
        reviewerId: ctx.user.id,
        reviewerRole: ctx.user.role,
        remarks: input.remarks,
      });
      return { success: true, ...result };
    }),

  reRequest: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      await reRequestStock(input.id, ctx.user.id);
      return { success: true };
    }),
});
