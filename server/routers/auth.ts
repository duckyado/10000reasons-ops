import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import * as db from "../db";
import { getSessionCookieOptions } from "../_core/cookies";
import { googleLoginEnabled } from "../_core/env";
import {
  hashPassword,
  MIN_PASSWORD_LENGTH,
  clearLoginFailures,
  isLoginLocked,
  normalizeUsername,
  recordLoginFailure,
  verifyPassword,
} from "../_core/passwords";
import { createSessionToken } from "../_core/sdk";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";

export const authRouter = router({
  me: publicProcedure.query(({ ctx }) => (ctx.user ? db.toSafeUser(ctx.user) : null)),

  config: publicProcedure.query(() => ({ googleEnabled: googleLoginEnabled() })),

  login: publicProcedure
    .input(z.object({ username: z.string().min(1).max(64), password: z.string().min(1).max(200) }))
    .mutation(async ({ input, ctx }) => {
      const username = normalizeUsername(input.username);
      const keys = [`u:${username}`, `ip:${ctx.req.ip ?? "unknown"}`];
      if (isLoginLocked(keys)) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many wrong attempts. Please wait 15 minutes or ask your manager to reset your password.",
        });
      }
      const user = await db.getUserByUsername(username);
      const ok = user && !user.removedAt ? await verifyPassword(input.password, user.passwordHash) : false;
      if (!user || !ok) {
        recordLoginFailure(keys);
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Wrong username or password." });
      }
      clearLoginFailures(keys);
      await db.touchUserLastSignedIn(user.id);
      const token = await createSessionToken(user.openId, user.name ?? "", user.sessionVersion ?? 0);
      ctx.res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(ctx.req), maxAge: ONE_YEAR_MS });
      return { success: true, mustChangePassword: Boolean(user.mustChangePassword) } as const;
    }),

  /** Staff choose their own password (required after a Manager reset). */
  changePassword: protectedProcedure
    .input(
      z.object({
        currentPassword: z.string().min(1).max(200),
        newPassword: z
          .string()
          .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
          .max(200),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (!ctx.user.passwordHash) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This account signs in with Google and has no password." });
      }
      if (!(await verifyPassword(input.currentPassword, ctx.user.passwordHash))) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Your current (or temporary) password is not correct." });
      }
      if (input.newPassword === input.currentPassword) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a password different from the temporary one." });
      }
      const updated = await db.setOwnPassword(ctx.user.id, await hashPassword(input.newPassword));
      // Keep this device signed in with the new session version.
      const token = await createSessionToken(ctx.user.openId, ctx.user.name ?? "", updated?.sessionVersion ?? 0);
      ctx.res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(ctx.req), maxAge: ONE_YEAR_MS });
      return { success: true } as const;
    }),

  logout: publicProcedure.mutation(({ ctx }) => {
    const cookieOptions = getSessionCookieOptions(ctx.req);
    ctx.res.clearCookie(COOKIE_NAME, cookieOptions);
    return { success: true } as const;
  }),
});
