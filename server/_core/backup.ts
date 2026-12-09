import type { Express } from "express";
import type { Pool } from "mysql2/promise";
import { getPool } from "../db";
import { authenticateRequest } from "./sdk";

const CHUNK = 500;

function sqlValue(pool: Pool, value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (value instanceof Date) return pool.escape(value.toISOString().slice(0, 19).replace("T", " "));
  if (Buffer.isBuffer(value)) return `X'${value.toString("hex")}'`;
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  return pool.escape(String(value));
}

/**
 * Writes a complete, restorable copy of every table (structure + rows) as one
 * .sql file — the same kind of file the Manus export used.
 */
export async function writeSqlBackup(pool: Pool, write: (chunk: string) => void) {
  const [tableRows] = await pool.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME"
  );
  write(`-- 10,000 Reasons operations database backup\n-- Created UTC: ${new Date().toISOString()}\n`);
  write("-- Restore into an EMPTY database. See DEPLOY.md.\nSET NAMES utf8mb4;\nSET time_zone = '+00:00';\nSET FOREIGN_KEY_CHECKS = 0;\n");
  for (const { name } of tableRows as { name: string }[]) {
    const [createRows] = await pool.query(`SHOW CREATE TABLE \`${name}\``);
    const createSql = (createRows as Record<string, string>[])[0]?.["Create Table"];
    write(`\n-- ${name}\n${createSql};\n`);
    let offset = 0;
    for (;;) {
      const [rows] = await pool.query({ sql: `SELECT * FROM \`${name}\` LIMIT ? OFFSET ?`, values: [CHUNK, offset], timezone: "Z" } as never);
      const list = rows as Record<string, unknown>[];
      if (list.length === 0) break;
      const columns = Object.keys(list[0]!).map(c => `\`${c}\``).join(", ");
      const values = list.map(row => `(${Object.values(row).map(v => sqlValue(pool, v)).join(", ")})`).join(",\n");
      write(`INSERT INTO \`${name}\` (${columns}) VALUES\n${values};\n`);
      offset += list.length;
      if (list.length < CHUNK) break;
    }
  }
  write("\nSET FOREIGN_KEY_CHECKS = 1;\n");
}

export function registerBackupRoute(app: Express) {
  app.get("/api/backup", async (req, res) => {
    let role = "";
    try {
      const user = await authenticateRequest(req);
      role = user.mustChangePassword ? "" : user.role;
    } catch {
      res.status(401).send("Please sign in.");
      return;
    }
    if (role !== "manager") {
      res.status(403).send("Only managers can download backups.");
      return;
    }
    const pool = getPool();
    if (!pool) {
      res.status(503).send("Database not configured.");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/sql; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="10000-reasons-backup-${stamp}.sql"`);
    res.setHeader("Cache-Control", "no-store");
    try {
      await writeSqlBackup(pool, chunk => res.write(chunk));
      res.end();
    } catch (error) {
      console.error("[Backup] Failed:", error);
      res.end("\n-- BACKUP FAILED PART-WAY. Do not use this file.\n");
    }
  });
}
