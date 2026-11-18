import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { inventoryRouter, inventoryReportRouter, auditRouter, reconcileRouter } from "./routers/inventory";
import { portioningRouter } from "./routers/portioning";
import { stockRequestsRouter } from "./routers/stockRequests";
import { leavesRouter } from "./routers/leaves";
import { dashboardRouter } from "./routers/dashboard";
import { rosterRouter } from "./routers/roster";
import { labStudentPromoRouter } from "./routers/labStudentPromo";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  inventory: inventoryRouter,
  inventoryReport: inventoryReportRouter,
  audit: auditRouter,
  reconcile: reconcileRouter,
  portioning: portioningRouter,
  stockRequests: stockRequestsRouter,
  leaves: leavesRouter,
  dashboard: dashboardRouter,
  roster: rosterRouter,
  labStudentPromo: labStudentPromoRouter,
});

export type AppRouter = typeof appRouter;
