import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { pushSubscriptions, userNotifications, users, type StockRequest } from "../drizzle/schema";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import { sendEmail } from "./_core/mailer";
import { sendPush } from "./_core/push";

export type NewNotification = {
  type: string;
  title: string;
  content: string;
  link?: string;
};

/**
 * Notifies one staff member three ways: the bell inside the app (always), a
 * phone/browser pop-up on every device they turned on, and an email when
 * their account has an email address. Pop-up and email failures are logged
 * and ignored — the bell notification is always kept.
 */
export async function notifyUser(userId: number, notification: NewNotification, appUrl = ENV.appUrl) {
  const db = await getDb();
  if (!db) return;
  await db.insert(userNotifications).values({
    userId,
    type: notification.type,
    title: notification.title.slice(0, 255),
    content: notification.content,
    link: notification.link ?? null,
  });

  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  await Promise.all(
    subs.map(async sub => {
      const result = await sendPush(sub, {
        title: notification.title,
        body: notification.content,
        url: notification.link ?? "/",
        tag: notification.type,
      });
      if (result === "gone") await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
    })
  );

  const [recipient] = await db.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  if (recipient?.email) {
    await sendEmail({
      to: recipient.email,
      subject: notification.title,
      lines: [`Hi ${recipient.name?.split(" ")[0] || "there"},`, notification.content],
      link: appUrl && notification.link ? `${appUrl}${notification.link}` : appUrl || undefined,
    });
  }
}

const fmtQty = (value: string | number | null | undefined) => {
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : String(value ?? "");
};

/** Builds one message per staff member for the stock requests just declined. */
export function buildStockDeclineMessages(
  declined: Pick<StockRequest, "id" | "itemName" | "quantityNeeded" | "unit" | "submittedById">[],
  reason: string | undefined,
  reviewerName: string
) {
  const bySubmitter = new Map<number, typeof declined>();
  for (const request of declined) {
    const list = bySubmitter.get(request.submittedById) ?? [];
    list.push(request);
    bySubmitter.set(request.submittedById, list);
  }
  const trimmedReason = reason?.trim().replace(/[.!?]*$/, "");
  const why = trimmedReason ? `Reason: ${trimmedReason}.` : "No reason was given.";
  return Array.from(bySubmitter.entries()).map(([userId, requests]) => {
    const items = requests.map(r => `${r.itemName} (${fmtQty(r.quantityNeeded)} ${r.unit})`);
    const title =
      requests.length === 1
        ? `Stock request declined: ${requests[0]!.itemName}`
        : `${requests.length} stock requests declined`;
    const content =
      requests.length === 1
        ? `${reviewerName} declined your request for ${items[0]}. ${why} You can re-request it from Stock Requests.`
        : `${reviewerName} declined your requests for ${items.join(", ")}. ${why} You can re-request them from Stock Requests.`;
    return { userId, notification: { type: "stock_request_declined", title, content, link: "/stock-requests" } };
  });
}

export async function notifyStockDeclines(
  declined: Pick<StockRequest, "id" | "itemName" | "quantityNeeded" | "unit" | "submittedById">[],
  reason: string | undefined,
  reviewerName: string,
  appUrl?: string
) {
  const messages = buildStockDeclineMessages(declined, reason, reviewerName);
  for (const message of messages) {
    try {
      await notifyUser(message.userId, message.notification, appUrl);
    } catch (error) {
      console.warn("[Notify] Stock decline notification failed:", String(error));
    }
  }
}

// ─── Bell queries ────────────────────────────────────────────────────────────
export async function listNotifications(userId: number, limit = 30) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(userNotifications)
    .where(eq(userNotifications.userId, userId))
    .orderBy(desc(userNotifications.createdAt), desc(userNotifications.id))
    .limit(limit);
}

export async function countUnread(userId: number) {
  const db = await getDb();
  if (!db) return 0;
  const [row] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(userNotifications)
    .where(and(eq(userNotifications.userId, userId), isNull(userNotifications.readAt)));
  return Number(row?.count ?? 0);
}

export async function markRead(userId: number, id?: number) {
  const db = await getDb();
  if (!db) return;
  const conditions = [eq(userNotifications.userId, userId), isNull(userNotifications.readAt)];
  if (id !== undefined) conditions.push(eq(userNotifications.id, id));
  await db.update(userNotifications).set({ readAt: new Date() }).where(and(...conditions));
}

export async function savePushSubscription(userId: number, sub: { endpoint: string; p256dh: string; auth: string }) {
  const db = await getDb();
  if (!db) throw new Error("DB unavailable");
  await db
    .insert(pushSubscriptions)
    .values({ userId, ...sub })
    .onDuplicateKeyUpdate({ set: { userId, p256dh: sub.p256dh, auth: sub.auth } });
}

export async function removePushSubscription(userId: number, endpoint: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

/** Team awareness: one bell-only notice to everyone else when the Manager declines. */
export function buildTeamDeclineMessage(
  declined: Array<Pick<StockRequest, "itemName" | "quantityNeeded" | "unit"> & { requesterName: string | null }>,
  reason: string | undefined,
  reviewerName: string
) {
  if (declined.length === 0) return null;
  const items = declined.map(r => `${r.itemName} (${fmtQty(r.quantityNeeded)} ${r.unit}, ${r.requesterName?.split(" ")[0] || "staff"})`);
  const trimmedReason = reason?.trim().replace(/[.!?]*$/, "");
  return {
    type: "stock_request_declined_team",
    title: declined.length === 1 ? `Declined: ${declined[0]!.itemName}` : `${declined.length} stock requests declined`,
    content: `${reviewerName} declined ${items.join(", ")}.${trimmedReason ? ` Reason: ${trimmedReason}.` : ""}`,
    link: "/stock-requests",
  };
}

export async function notifyTeamOfDeclines(
  declined: Pick<StockRequest, "itemName" | "quantityNeeded" | "unit" | "submittedById">[],
  reason: string | undefined,
  reviewer: { id: number; name: string }
) {
  const db = await getDb();
  if (!db || declined.length === 0) return;
  const requesterIds = new Set(declined.map(r => r.submittedById));
  const people = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.isApproved, 1), isNull(users.removedAt)));
  const nameOf = new Map(people.map(p => [p.id, p.name]));
  const message = buildTeamDeclineMessage(
    declined.map(r => ({ ...r, requesterName: nameOf.get(r.submittedById) ?? null })),
    reason,
    reviewer.name
  );
  if (!message) return;
  const recipients = people.filter(p => p.id !== reviewer.id && !requesterIds.has(p.id));
  if (recipients.length === 0) return;
  await db.insert(userNotifications).values(recipients.map(p => ({ userId: p.id, ...message })));
}
