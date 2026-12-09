import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const KEY_LENGTH = 64;

export const MIN_PASSWORD_LENGTH = 6;

const TEMP_WORDS = ["Brew", "Latte", "Mocha", "Bean", "Crema", "Roast", "Kape", "Cocoa", "Matcha", "Toast", "Honey", "Caramel"];
/** Easy to read out loud or type on a phone, e.g. "Latte-4827". */
export function generateTemporaryPassword() {
  const word = TEMP_WORDS[randomBytes(1)[0] % TEMP_WORDS.length];
  const digits = (randomBytes(4).readUInt32BE(0) % 9000) + 1000;
  return `${word}-${digits}`;
}

/** Stored as "scrypt$<salt hex>$<hash hex>". */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function normalizeUsername(username: string) {
  return username.trim().toLowerCase();
}

export function isValidUsername(username: string) {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

// ─── Simple brute-force guard (per username + per IP, in memory) ────────────
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;
const failures = new Map<string, { count: number; firstAt: number }>();

function keyFresh(key: string) {
  const entry = failures.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.firstAt > WINDOW_MS) {
    failures.delete(key);
    return undefined;
  }
  return entry;
}

export function isLoginLocked(keys: string[]) {
  return keys.some(key => (keyFresh(key)?.count ?? 0) >= MAX_FAILURES);
}

export function recordLoginFailure(keys: string[]) {
  for (const key of keys) {
    const entry = keyFresh(key);
    if (entry) entry.count += 1;
    else failures.set(key, { count: 1, firstAt: Date.now() });
  }
}

export function clearLoginFailures(keys: string[]) {
  for (const key of keys) failures.delete(key);
}
