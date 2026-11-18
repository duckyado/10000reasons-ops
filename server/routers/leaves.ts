import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createLeaveRequest, getLeaveRequests, updateLeaveRequest } from "../db";
import { protectedProcedure, router } from "../_core/trpc";
import { resolveAdjustmentHours } from "../../shared/attendanceTime";

export const leavesRouter = router({
  list: protectedProcedure
    .input(
      z.object({
        myOnly: z.boolean().optional(),
        status: z.string().optional(),
      })
    )
    .query(async ({ input, ctx }) => {
      const filters: { submittedById?: number; status?: string } = {};
      if (input.myOnly) filters.submittedById = ctx.user.id;
      if (input.status) filters.status = input.status;
      return getLeaveRequests(filters);
    }),

  file: protectedProcedure
    .input(
      z.object({
        leaveType: z.enum(["regular", "emergency", "sick", "overtime", "undertime", "early_in", "early_out", "others"]),
        startDate: z.string(),
        endDate: z.string(),
        timeIn: z.string().max(5).optional(),
        timeOut: z.string().max(5).optional(),
        adjustmentHours: z.string().optional(),
        reason: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const isTimeAdjustment = ["overtime", "undertime", "early_in", "early_out"].includes(input.leaveType);
      const adjustmentHours = isTimeAdjustment ? resolveAdjustmentHours(input.leaveType as "overtime" | "undertime" | "early_in" | "early_out", input.timeIn, input.timeOut, input.adjustmentHours) : null;
      if (isTimeAdjustment && !adjustmentHours) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Enter both times for automatic calculation, or provide the adjustment hours." });
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await createLeaveRequest({ ...input, adjustmentHours: adjustmentHours ?? undefined, endDate: isTimeAdjustment ? input.startDate : input.endDate, submittedById: ctx.user.id } as any);
      return { success: true };
    }),

  review: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        approved: z.boolean(),
        remarks: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only Manager can approve/reject leaves" });
      }
      await updateLeaveRequest(input.id, {
        status: input.approved ? "approved" : "rejected",
        reviewedById: ctx.user.id,
        reviewedAt: new Date(),
        reviewerRemarks: input.remarks,
      });
      return { success: true };
    }),
});
