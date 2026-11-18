import * as webpushModule from "web-push";
import { eq } from "drizzle-orm";
import { appSettings } from "../../drizzle/schema";
import { getDb } from "../db";
import { ENV } from "./env";

// web-push is published as CommonJS; this works under both bundlers and plain Node.
const webpush = ((webpushModule as unknown as { default?: typeof webpushModule }).default ?? webpushModule) as typeof webpushModule;

type VapidKeys = { publicKey: string; privateKey: string };
let cachedKeys: VapidKeys | null = null;

/**
 * Phone/browser notifications need a key pair. The app makes one the first
 * time it is needed and keeps it in the database, so there is nothing to set up.
 */
export async function getVapidKeys(): Promise<VapidKeys | null> {
  if (cachedKeys) return cachedKeys;
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(appSettings).where(eq(appSettings.settingKey, "vapid_keys")).limit(1);
  if (rows[0]) {
    cachedKeys = JSON.parse(rows[0].settingValue) as VapidKeys;
    return cachedKeys;
  }
  const generated = webpush.generateVAPIDKeys();
  try {
    await db.insert(appSettings).values({ settingKey: "vapid_keys", settingValue: JSON.stringify(generated) });
    cachedKeys = generated;
  } catch {
    // Another request created them at the same moment — use the stored pair.
    const again = await db.select().from(appSettings).where(eq(appSettings.settingKey, "vapid_keys")).limit(1);
    cachedKeys = again[0] ? (JSON.parse(again[0].settingValue) as VapidKeys) : null;
  }
  return cachedKeys;
}

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

/** Returns "gone" when the device unsubscribed, so the caller can forget it. */
export async function sendPush(target: PushTarget, message: { title: string; body: string; url?: string; tag?: string }) {
  const keys = await getVapidKeys();
  if (!keys) return "skipped" as const;
  const subject = ENV.ownerEmail ? `mailto:${ENV.ownerEmail}` : ENV.appUrl || "mailto:owner@example.com";
  try {
    await webpush.sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(message),
      { vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 60 * 60 * 24 }
    );
    return "sent" as const;
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone" as const;
    console.warn("[Push] Failed to send:", status ?? String(error));
    return "failed" as const;
  }
}
