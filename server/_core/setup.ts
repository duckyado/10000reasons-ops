import type { Express, Request, Response } from "express";
import type { Pool } from "mysql2/promise";
import { timingSafeEqual } from "node:crypto";
import { getPool, getUsersByEmail, getUserByUsername, setOwnPassword, setUserStaffLogin } from "../db";
import { ENV } from "./env";
import { hashPassword, isValidUsername, MIN_PASSWORD_LENGTH, normalizeUsername } from "./passwords";
import { upgradeSchema } from "./schemaUpgrade";

/**
 * One-time setup for a brand-new, EMPTY database: upload the Manus database
 * export (or a "Download backup" file) from the browser and create the
 * owner's sign-in. It only works while the database has no tables and only
 * with the SETUP_TOKEN from the hosting settings, so it can never overwrite
 * live data. Once data is loaded the page reports that setup is finished.
 */

const setupToken = () => (process.env.SETUP_TOKEN ?? "").trim();
let running = false;
let wrongTokens = 0;

export function splitSqlStatements(text: string) {
  const statements: string[] = [];
  let current = "";
  for (const line of text.replace(/^﻿/, "").split(/\r?\n/)) {
    if (!current && (line.trim() === "" || line.trimStart().startsWith("--"))) continue;
    current += (current ? "\n" : "") + line;
    if (line.trimEnd().endsWith(";")) {
      statements.push(current.trim().replace(/;$/, ""));
      current = "";
    }
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

async function tableNames(pool: Pool) {
  const [rows] = await pool.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()"
  );
  return (rows as { name: string }[]).map(row => row.name);
}

function tokenMatches(given: string) {
  const expected = setupToken();
  if (expected.length < 12 || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>First-time setup — 10,000 Reasons</title>
<style>body{font-family:system-ui,Arial,sans-serif;background:#f7f1e8;color:#2b1d14;margin:0;padding:24px}
main{max-width:460px;margin:0 auto;background:#fff;border:1px solid #e5d9c6;border-radius:14px;padding:24px}
h1{font-size:20px;margin:0 0 6px}p{line-height:1.5;font-size:14px}label{display:block;font-weight:600;font-size:14px;margin:14px 0 6px}
input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #cdbda6;border-radius:8px;font-size:15px}
button{margin-top:18px;width:100%;padding:12px;border:0;border-radius:8px;background:#2b1d14;color:#f5e6c8;font-size:15px;font-weight:600}
button:disabled{opacity:.5}.note{font-size:12px;color:#7a6a58}#msg{margin-top:14px;font-size:14px;white-space:pre-wrap}
.ok{color:#14632f}.err{color:#a11}</style></head><body><main>${body}</main></body></html>`;

export function registerSetupRoutes(app: Express) {
  app.get("/setup", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const pool = getPool();
    if (!pool) {
      res.status(503).send(page("<h1>Database not connected</h1><p>Set DATABASE_URL in the hosting settings, then reload.</p>"));
      return;
    }
    const tables = await tableNames(pool).catch(() => null);
    if (tables === null) {
      res.status(503).send(page("<h1>Can't reach the database</h1><p>Check DATABASE_URL in the hosting settings.</p>"));
      return;
    }
    if (tables.length > 0) {
      res.send(page('<h1>Setup is finished ✅</h1><p>Your data is already loaded. <a href="/">Go to sign in</a>.</p>'));
      return;
    }
    if (setupToken().length < 12) {
      res.send(page("<h1>Almost ready</h1><p>Add a SETUP_TOKEN (at least 12 characters) in the hosting settings, then reload this page.</p>"));
      return;
    }
    res.send(
      page(`<h1>First-time setup</h1>
<p>Load your data from the Manus <strong>database export</strong> (the <code>database_dump.sql</code> file inside the zip), and create your own Manager sign-in.</p>
<form id="f">
<label for="token">Setup code</label><input id="token" autocomplete="off" required>
<p class="note">Copy SETUP_TOKEN from your Render service → Environment.</p>
<label for="file">database_dump.sql</label><input id="file" type="file" accept=".sql" required>
<label for="username">Your username</label><input id="username" autocapitalize="none" placeholder="e.g. jus" required>
<label for="password">Your password</label><input id="password" type="password" minlength="${MIN_PASSWORD_LENGTH}" required>
<p class="note">This sign-in is attached to ${ENV.ownerEmail ? `the account for <strong>${ENV.ownerEmail.replace(/[<>&"]/g, "")}</strong>` : "a new Manager account"}.</p>
<button id="go">Load data</button></form><div id="msg"></div>
<script>
const f=document.getElementById('f'),msg=document.getElementById('msg'),go=document.getElementById('go');
f.onsubmit=async e=>{e.preventDefault();const file=document.getElementById('file').files[0];if(!file)return;
go.disabled=true;msg.className='';msg.textContent='Reading file…';
try{const sql=await file.text();msg.textContent='Loading data — this can take a minute. Keep this page open…';
const r=await fetch('/api/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:document.getElementById('token').value.trim(),sql,username:document.getElementById('username').value,password:document.getElementById('password').value})});
const d=await r.json();if(!r.ok)throw new Error(d.error||'Setup failed');
msg.className='ok';msg.innerHTML='Done! Loaded '+d.tables+' tables and '+d.rows+' rows.<br>Sign in as <b>'+d.username+'</b>. <a href="/">Go to sign in →</a>';f.remove();}
catch(err){msg.className='err';msg.textContent=err.message;go.disabled=false;}};
</script>`)
    );
  });

  app.post("/api/setup", async (req: Request, res: Response) => {
    const pool = getPool();
    const { token, sql, username: rawUsername, password } = (req.body ?? {}) as Record<string, unknown>;
    const fail = (status: number, error: string) => res.status(status).json({ error });
    if (!pool) return fail(503, "Database not configured.");
    if (wrongTokens >= 10) return fail(429, "Too many wrong setup codes. Restart the service to try again.");
    if (typeof token !== "string" || !tokenMatches(token)) {
      wrongTokens += 1;
      return fail(403, "That setup code is not correct.");
    }
    if (typeof sql !== "string" || !/CREATE TABLE/i.test(sql)) return fail(400, "Choose the database_dump.sql file from the export.");
    const username = normalizeUsername(typeof rawUsername === "string" ? rawUsername : "");
    if (!isValidUsername(username)) return fail(400, "Username must be 3–32 letters, numbers, dots, dashes or underscores.");
    if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) return fail(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (running) return fail(409, "Setup is already running.");
    running = true;
    try {
      if ((await tableNames(pool)).length > 0) return fail(409, "Setup is finished — the database already has data.");
      const statements = splitSqlStatements(sql);
      const connection = await pool.getConnection();
      try {
        for (let index = 0; index < statements.length; index++) {
          try {
            await connection.query(statements[index]!);
          } catch (error) {
            // Leave the database empty again so setup can be retried.
            await connection.query("SET FOREIGN_KEY_CHECKS = 0").catch(() => undefined);
            for (const name of await tableNames(pool)) await connection.query(`DROP TABLE IF EXISTS \`${name}\``);
            throw new Error(`Import stopped at statement ${index + 1}: ${(error as Error).message}. Nothing was kept — fix the file and try again.`);
          }
        }
      } finally {
        connection.release();
      }
      await upgradeSchema(pool);

      // Attach the owner's sign-in.
      let ownerId: number | undefined = ENV.ownerEmail ? (await getUsersByEmail(ENV.ownerEmail))[0]?.id : undefined;
      const taken = await getUserByUsername(username);
      if (taken && taken.id !== ownerId) {
        return res.status(200).json({ ...(await countRows(pool)), username: null, warning: `Data loaded, but the username "${username}" belongs to someone else. Use scripts/set-login.mjs or ask Claude.` });
      }
      if (!ownerId) {
        await pool.query(
          "INSERT INTO users (openId, name, email, username, loginMethod, role, isApproved) VALUES (?, ?, ?, ?, 'password', 'manager', 1)",
          [`local:${username}`, "Owner", ENV.ownerEmail || null, username]
        );
        ownerId = (await getUserByUsername(username))?.id;
      }
      if (!ownerId) throw new Error("Could not create the owner account.");
      await setUserStaffLogin(ownerId, { username });
      await setOwnPassword(ownerId, await hashPassword(password)); // the owner's own password, not temporary
      await pool.query("UPDATE users SET role = 'manager', isApproved = 1 WHERE id = ?", [ownerId]);
      return res.json({ ...(await countRows(pool)), username });
    } catch (error) {
      console.error("[Setup] Failed:", error);
      return fail(500, (error as Error).message);
    } finally {
      running = false;
    }
  });
}

async function countRows(pool: Pool) {
  const names = await tableNames(pool);
  let rows = 0;
  for (const name of names) {
    const [result] = await pool.query(`SELECT COUNT(*) AS n FROM \`${name}\``);
    rows += Number((result as { n: number }[])[0]?.n ?? 0);
  }
  return { tables: names.length, rows };
}

/**
 * Owner lock-out rescue. In the hosting settings, add
 *   OWNER_LOGIN_RESET = username:new-password
 * and redeploy. On start-up the owner's account (OWNER_EMAIL) gets that
 * username and password. Remove the setting afterwards.
 */
export async function applyOwnerLoginReset() {
  const raw = (process.env.OWNER_LOGIN_RESET ?? "").trim();
  if (!raw) return;
  const split = raw.indexOf(":");
  const username = normalizeUsername(split > 0 ? raw.slice(0, split) : "");
  // Spaces around the colon are almost always typing slips, never part of the password.
  const password = split > 0 ? raw.slice(split + 1).trim() : "";
  if (!isValidUsername(username) || password.length < MIN_PASSWORD_LENGTH) {
    console.warn("[Owner reset] OWNER_LOGIN_RESET must look like username:password (password 6+ characters).");
    return;
  }
  if (!ENV.ownerEmail) {
    console.warn("[Owner reset] Set OWNER_EMAIL so the owner's account can be found.");
    return;
  }
  const owner = (await getUsersByEmail(ENV.ownerEmail))[0];
  if (!owner) {
    console.warn(`[Owner reset] No account with email ${ENV.ownerEmail}.`);
    return;
  }
  const taken = await getUserByUsername(username);
  if (taken && taken.id !== owner.id) {
    console.warn(`[Owner reset] Username "${username}" belongs to another account; choose a different one.`);
    return;
  }
  await setUserStaffLogin(owner.id, { username });
  await setOwnPassword(owner.id, await hashPassword(password));
  const pool = getPool();
  await pool?.query("UPDATE users SET role = 'manager', isApproved = 1 WHERE id = ?", [owner.id]);
  console.log(`[Owner reset] Owner can now sign in as "${username}". Remove OWNER_LOGIN_RESET from the settings.`);
}
