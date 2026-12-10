import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { appSettings } from "../../drizzle/schema";
import { getDb, getUserByUsername, getUsersByEmail, setOwnPassword, setUserStaffLogin } from "../db";
import { ENV, emailEnabled } from "./env";
import { sendEmail } from "./mailer";
import { hashPassword, isValidUsername, MIN_PASSWORD_LENGTH, normalizeUsername } from "./passwords";

/**
 * "Forgot password" for the OWNER only. A one-time link is emailed to
 * OWNER_EMAIL; nobody else can receive one. Staff are reset by the Manager.
 */
const KEY = "owner_reset_token";
const LINK_MINUTES = 30;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

let recentRequests: number[] = [];

export async function requestOwnerReset(email: string, baseUrl: string) {
  // At most 3 emails per 15 minutes, whoever asks.
  const now = Date.now();
  recentRequests = recentRequests.filter(t => now - t < 15 * 60 * 1000);
  if (recentRequests.length >= 3) return;
  if (!emailEnabled() || !ENV.ownerEmail) return;
  if (email.trim().toLowerCase() !== ENV.ownerEmail) return;
  const owner = (await getUsersByEmail(ENV.ownerEmail))[0];
  if (!owner) return;
  recentRequests.push(now);

  const token = randomBytes(32).toString("base64url");
  const db = await getDb();
  if (!db) return;
  const value = JSON.stringify({ hash: sha(token), expires: now + LINK_MINUTES * 60 * 1000, userId: owner.id });
  await db
    .insert(appSettings)
    .values({ settingKey: KEY, settingValue: value })
    .onDuplicateKeyUpdate({ set: { settingValue: value } });
  await sendEmail({
    to: ENV.ownerEmail,
    subject: "Reset your 10,000 Reasons sign-in",
    lines: [
      `Hi ${owner.name?.split(" ")[0] ?? ""},`,
      `Someone (hopefully you) asked to reset the owner sign-in. Your current username is: ${owner.username ?? "(none yet)"}.`,
      `Use the button below within ${LINK_MINUTES} minutes to choose a new username and password. It works once.`,
      "If you didn't ask for this, ignore this email — nothing changes.",
    ],
    link: `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`,
  });
}

export async function ownerResetInfo(token: string) {
  const entry = await readToken(token);
  if (!entry) return null;
  const owner = (await getUsersByEmail(ENV.ownerEmail))[0];
  return owner && owner.id === entry.userId ? { username: owner.username ?? "" } : null;
}

export async function completeOwnerReset(token: string, rawUsername: string, password: string) {
  const entry = await readToken(token);
  if (!entry) throw new Error("This reset link has expired or was already used. Ask for a new one.");
  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) throw new Error("Username must be 3–32 letters, numbers, dots, dashes or underscores.");
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  const taken = await getUserByUsername(username);
  if (taken && taken.id !== entry.userId) throw new Error("That username is used by someone else. Choose another.");
  const db = await getDb();
  await db?.delete(appSettings).where(eq(appSettings.settingKey, KEY)); // one use only
  await setUserStaffLogin(entry.userId, { username });
  await setOwnPassword(entry.userId, await hashPassword(password));
  return { username };
}

async function readToken(token: string) {
  const db = await getDb();
  if (!db || !token) return null;
  const [row] = await db.select().from(appSettings).where(eq(appSettings.settingKey, KEY)).limit(1);
  if (!row) return null;
  const entry = JSON.parse(row.settingValue) as { hash: string; expires: number; userId: number };
  const given = Buffer.from(sha(token));
  const stored = Buffer.from(entry.hash);
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) return null;
  if (Date.now() > entry.expires) return null;
  return entry;
}
