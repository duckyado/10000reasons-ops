#!/usr/bin/env node
/**
 * Gives an existing account a staff login (username + password) and makes sure
 * it is approved. Handy for the very first sign-in, or if a manager is locked out.
 *
 *   DATABASE_URL="mysql://..." node scripts/set-login.mjs owner@gmail.com jus "a-strong-password"
 */
import "dotenv/config";
import { randomBytes, scryptSync } from "node:crypto";
import mysql from "mysql2/promise";

const [email, usernameRaw, password] = process.argv.slice(2);
if (!email || !usernameRaw || !password) {
  console.error('Usage: node scripts/set-login.mjs <account email> <username> "<password>"');
  process.exit(1);
}
const username = usernameRaw.trim().toLowerCase();
if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
  console.error("Username must be 3–32 characters: letters, numbers, dots, dashes or underscores.");
  process.exit(1);
}
if (password.length < 6) {
  console.error("Password must be at least 6 characters.");
  process.exit(1);
}

const url = new URL((process.env.DATABASE_URL || "").trim());
const isLocal = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
url.searchParams.delete("ssl");
const db = await mysql.createConnection({
  uri: url.toString(),
  ...(isLocal ? {} : { ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true } }),
});

const [rows] = await db.query(
  "SELECT id, name, role FROM users WHERE LOWER(email) = ? ORDER BY isApproved DESC, lastSignedIn DESC LIMIT 1",
  [email.trim().toLowerCase()]
);
if (rows.length === 0) {
  console.error(`No account with email ${email}.`);
  process.exit(1);
}
const [taken] = await db.query("SELECT id FROM users WHERE username = ? AND id <> ?", [username, rows[0].id]);
if (taken.length > 0) {
  console.error(`Username "${username}" is already used by another account.`);
  process.exit(1);
}
const salt = randomBytes(16);
const hash = scryptSync(password, salt, 64);
await db.query("UPDATE users SET username = ?, passwordHash = ?, isApproved = 1 WHERE id = ?", [
  username,
  `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`,
  rows[0].id,
]);
console.log(`Done: ${rows[0].name} (${rows[0].role}) can now sign in as "${username}".`);
await db.end();
