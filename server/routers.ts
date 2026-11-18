import { systemRouter } from "./_core/systemRouter";
import { router } from "./_core/trpc";
import { authRouter } from "./routers/auth";
import { notificationsRouter } from "./routers/notifications";
import { inventoryRouter, inventoryReportRouter, auditRouter, reconcileRouter } from "./routers/inventory";
import { portioningRouter } from "./routers/portioning";
import { stockRequestsRouter } from "./routers/stockRequests";
import { dashboardRouter } from "./routers/dashboard";
import { rosterRouter } from "./routers/roster";
import { labStudentPromoRouter } from "./routers/labStudentPromo";

export const appRouter = router({
  system: systemRouter,
  auth: authRouter,
  notifications: notificationsRouter,
  inventory: inventoryRouter,
  inventoryReport: inventoryReportRouter,
  audit: auditRouter,
  reconcile: reconcileRouter,
  portioning: portioningRouter,
  stockRequests: stockRequestsRouter,
  dashboard: dashboardRouter,
  roster: rosterRouter,
  labStudentPromo: labStudentPromoRouter,
});

export type AppRouter = typeof appRouter;
