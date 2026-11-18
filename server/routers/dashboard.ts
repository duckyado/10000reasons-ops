import { getDashboardStats, getAllUsers, updateUserRole, approveUser } from "../db";
import { protectedProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";

export const dashboardRouter = router({
  stats: protectedProcedure.query(() => getDashboardStats()),

  listUsers: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN" });
    return getAllUsers();
  }),

  updateUserRole: protectedProcedure
    .input(z.object({ userId: z.number(), role: z.enum(["staff", "head_chef", "manager"]) }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN" });
      await updateUserRole(input.userId, input.role);
      return { success: true };
    }),

  approveUser: protectedProcedure
    .input(z.object({ userId: z.number(), approved: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "manager") throw new TRPCError({ code: "FORBIDDEN" });
      await approveUser(input.userId, input.approved);
      return { success: true };
    }),
});
