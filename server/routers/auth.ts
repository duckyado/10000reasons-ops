import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import * as db from "../db";
import { getSessionCookieOptions } from "../_core/cookies";
import { googleLoginEnabled } from "../_core/env";
import {
  clearLoginFailures,
  isLoginLocked,
  normalizeUsername,
  recordLoginFailure,
  verifyPassword,
} from "../_core/passwords";
import { createSessionToken } from "../_core/sdk";
import { publicProcedure, router } from "../_core/trpc";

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
      const ok = user ? await verifyPassword(input.password, user.passwordHash) : false;
      if (!user || !ok) {
        recordLoginFailure(keys);
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Wrong username or password." });
      }
      clearLoginFailures(keys);
      await db.touchUserLastSignedIn(user.id);
      const token = await createSessionToken(user.openId, user.name ?? "");
      ctx.res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(ctx.req), maxAge: ONE_YEAR_MS });
      return { success: true } as const;
    }),

  logout: publicProcedure.mutation(({ ctx }) => {
    const cookieOptions = getSessionCookieOptions(ctx.req);
    ctx.res.clearCookie(COOKIE_NAME, cookieOptions);
    return { success: true } as const;
  }),
});
