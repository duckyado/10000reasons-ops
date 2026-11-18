import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { getVapidKeys } from "../_core/push";
import {
  countUnread,
  listNotifications,
  markRead,
  removePushSubscription,
  savePushSubscription,
} from "../staffNotifications";

export const notificationsRouter = router({
  list: protectedProcedure.query(({ ctx }) => listNotifications(ctx.user.id)),

  unreadCount: protectedProcedure.query(({ ctx }) => countUnread(ctx.user.id)),

  markRead: protectedProcedure
    .input(z.object({ id: z.number().optional() }))
    .mutation(async ({ input, ctx }) => {
      await markRead(ctx.user.id, input.id);
      return { success: true };
    }),

  pushPublicKey: protectedProcedure.query(async () => (await getVapidKeys())?.publicKey ?? null),

  subscribePush: protectedProcedure
    .input(
      z.object({
        endpoint: z.string().url().max(768),
        keys: z.object({ p256dh: z.string().min(1).max(255), auth: z.string().min(1).max(255) }),
      })
    )
    .mutation(async ({ input, ctx }) => {
      await savePushSubscription(ctx.user.id, { endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth });
      return { success: true };
    }),

  unsubscribePush: protectedProcedure
    .input(z.object({ endpoint: z.string().max(768) }))
    .mutation(async ({ input, ctx }) => {
      await removePushSubscription(ctx.user.id, input.endpoint);
      return { success: true };
    }),
});
