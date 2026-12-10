import {
  getDashboardStats,
  getAllUsers,
  updateUserRole,
  approveUser,
  createStaffLoginUser,
  getUserById,
  getUserByUsername,
  setUserStaffLogin,
  updateUserProfile,
  toSafeUser,
  userHistory,
  removeUserAccount,
  restoreUserAccount,
} from "../db";
import { ENV } from "../_core/env";
import { protectedProcedure, router } from "../_core/trpc";
import { generateTemporaryPassword, hashPassword, isValidUsername, MIN_PASSWORD_LENGTH, normalizeUsername } from "../_core/passwords";
import { z } from "zod";
import { TRPCError } from "@trpc/server";

const roleSchema = z.enum(["staff", "head_chef", "manager"]);
const passwordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(200);
const optionalEmail = z
  .string()
  .trim()
  .max(320)
  .optional()
  .transform(value => (value ? value.toLowerCase() : null))
  .refine(value => value === null || z.string().email().safeParse(value).success, "Enter a valid email address");

function requireManager(role: string) {
  if (role !== "manager") throw new TRPCError({ code: "FORBIDDEN" });
}

async function assertUsernameAvailable(username: string, exceptUserId?: number) {
  if (!isValidUsername(username)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Username must be 3–32 characters: letters, numbers, dots, dashes or underscores.",
    });
  }
  const existing = await getUserByUsername(username);
  if (existing && existing.id !== exceptUserId) {
    throw new TRPCError({ code: "CONFLICT", message: "That username is already taken." });
  }
}

export const dashboardRouter = router({
  stats: protectedProcedure.query(() => getDashboardStats()),

  listUsers: protectedProcedure.query(async ({ ctx }) => {
    requireManager(ctx.user.role);
    return getAllUsers();
  }),

  updateUserRole: protectedProcedure
    .input(z.object({ userId: z.number(), role: roleSchema }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      await updateUserRole(input.userId, input.role);
      return { success: true };
    }),

  approveUser: protectedProcedure
    .input(z.object({ userId: z.number(), approved: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      await approveUser(input.userId, input.approved);
      return { success: true };
    }),

  createStaffAccount: protectedProcedure
    .input(
      z.object({
        name: z.string().trim().min(1, "Enter the staff member's name").max(120),
        username: z.string().trim().min(1).max(64),
        password: passwordSchema,
        role: roleSchema,
        email: optionalEmail,
      })
    )
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      const username = normalizeUsername(input.username);
      await assertUsernameAvailable(username);
      const user = await createStaffLoginUser({
        name: input.name,
        username,
        passwordHash: await hashPassword(input.password),
        role: input.role,
        email: input.email,
      });
      return user ? toSafeUser(user) : null;
    }),

  /** Set or reset a staff login (username and/or password) for any account. */
  setStaffLogin: protectedProcedure
    .input(z.object({ userId: z.number(), username: z.string().trim().min(1).max(64), password: passwordSchema.optional() }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      const target = await getUserById(input.userId);
      if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Account not found." });
      const username = normalizeUsername(input.username);
      await assertUsernameAvailable(username, target.id);
      if (!target.passwordHash && !input.password) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Set a password for this staff login." });
      }
      await setUserStaffLogin(target.id, {
        username,
        passwordHash: input.password ? await hashPassword(input.password) : undefined,
      });
      return { success: true };
    }),

  /**
   * Forgot password: makes a temporary password (shown once to the Manager),
   * signs the person out everywhere, and makes them choose a new one at sign-in.
   * Accounts without a username get one from their name.
   */
  resetPassword: protectedProcedure
    .input(z.object({ userId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      if (input.userId === ctx.user.id)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Use “Change password” in the menu for your own account." });
      const target = await getUserById(input.userId);
      if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Account not found." });
      let username = target.username;
      if (!username) {
        const base =
          normalizeUsername((target.name ?? "staff").split(/\s+/)[0] ?? "staff").replace(/[^a-z0-9._-]/g, "") || "staff";
        const stem = base.length >= 3 ? base.slice(0, 28) : `${base}staff`;
        username = stem;
        for (let n = 2; await getUserByUsername(username); n++) username = `${stem}${n}`;
      }
      const tempPassword = generateTemporaryPassword();
      await setUserStaffLogin(target.id, { username, passwordHash: await hashPassword(tempPassword) });
      return { name: target.name, username, tempPassword };
    }),

  /** What a Delete would do: how much history the account has. */
  userHistory: protectedProcedure
    .input(z.object({ userId: z.number() }))
    .query(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      return userHistory(input.userId);
    }),

  removeUser: protectedProcedure
    .input(z.object({ userId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      if (input.userId === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "You can't delete your own account." });
      const target = await getUserById(input.userId);
      if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Account not found." });
      if (ENV.ownerEmail && target.email?.toLowerCase() === ENV.ownerEmail)
        throw new TRPCError({ code: "BAD_REQUEST", message: "The owner's account can't be deleted." });
      return removeUserAccount(input.userId);
    }),

  restoreUser: protectedProcedure
    .input(z.object({ userId: z.number() }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      await restoreUserAccount(input.userId);
      return { success: true };
    }),

  updateUserProfile: protectedProcedure
    .input(z.object({ userId: z.number(), name: z.string().trim().min(1).max(120), email: optionalEmail }))
    .mutation(async ({ input, ctx }) => {
      requireManager(ctx.user.role);
      await updateUserProfile(input.userId, { name: input.name, email: input.email });
      return { success: true };
    }),
});
