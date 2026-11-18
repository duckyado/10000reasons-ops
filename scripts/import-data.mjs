#!/usr/bin/env node
/**
 * Loads a database export (.sql) — the Manus export or one of the app's own
 * "Download backup" files — into an EMPTY database.
 *
 *   DATABASE_URL="mysql://..." node scripts/import-data.mjs path/to/file.sql
 *
 * It refuses to run if the database already has app data, so it can't
 * overwrite anything by accident.
 */
import "dotenv/config";
import fs from "node:fs";
import mysql from "mysql2/promise";

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error("Usage: node scripts/import-data.mjs path/to/export.sql");
  process.exit(1);
}
const databaseUrl = (process.env.DATABASE_URL || "").trim();
if (!databaseUrl) {
  console.error("Set DATABASE_URL first (the TiDB connection string).");
  process.exit(1);
}

const url = new URL(databaseUrl);
const isLocal = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
const sslDisabled = url.searchParams.get("ssl") === "false";
url.searchParams.delete("ssl");
const connection = await mysql.createConnection({
  uri: url.toString(),
  timezone: "Z",
  ...(isLocal || sslDisabled ? {} : { ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true } }),
});

const [existing] = await connection.query(
  "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()"
);
if (Number(existing[0].n) > 0) {
  console.error(`This database already has ${existing[0].n} tables. Import only into an EMPTY database.`);
  await connection.end();
  process.exit(1);
}

const text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
const statements = [];
let current = "";
for (const line of text.split(/\r?\n/)) {
  if (!current && (line.trim() === "" || line.trimStart().startsWith("--"))) continue;
  current += (current ? "\n" : "") + line;
  if (line.trimEnd().endsWith(";")) {
    statements.push(current.trim().replace(/;$/, ""));
    current = "";
  }
}
if (current.trim()) statements.push(current.trim());

console.log(`Importing ${statements.length} statements from ${file} ...`);
let done = 0;
for (const statement of statements) {
  try {
    await connection.query(statement);
  } catch (error) {
    console.error(`\nFailed on statement ${done + 1}:\n${statement.slice(0, 300)}...\n`);
    console.error(error.message);
    await connection.end();
    process.exit(1);
  }
  done += 1;
  if (done % 25 === 0) process.stdout.write(`  ${done}/${statements.length}\r`);
}

const [tables] = await connection.query(
  "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME"
);
let rows = 0;
for (const { name } of tables) {
  const [[{ n }]] = await connection.query(`SELECT COUNT(*) AS n FROM \`${name}\``);
  rows += Number(n);
}
console.log(`\nDone: ${tables.length} tables, ${rows} rows.`);
await connection.end();
