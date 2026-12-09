import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const DB_DOWN = /Failed query|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|PROTOCOL_CONNECTION_LOST|Too many connections|DB unavailable/i;

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  // Never show raw database errors to staff; say what is happening instead.
  errorFormatter({ shape, error }) {
    if (error.code === "INTERNAL_SERVER_ERROR") {
      const detail = `${error.message} ${String((error.cause as { code?: string } | undefined)?.code ?? "")}`;
      console.error("[API]", error.message, error.cause ?? "");
      return {
        ...shape,
        message: DB_DOWN.test(detail)
          ? "Can't reach the database right now. Please try again in a minute."
          : "Something went wrong. Please try again.",
      };
    }
    return shape;
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }
  if (ctx.user.mustChangePassword && !opts.path.startsWith("auth.")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Please choose a new password before continuing.",
    });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== 'manager') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
