import type { Pool } from "mysql2/promise";

/**
 * Brings a database restored from the Manus export up to date. It only adds
 * what is missing (new columns and tables), never drops or rewrites data, and
 * is safe to run on every start.
 */
const NEW_TABLES: Record<string, string> = {
  user_notifications: `CREATE TABLE IF NOT EXISTS \`user_notifications\` (
    \`id\` int NOT NULL AUTO_INCREMENT,
    \`userId\` int NOT NULL,
    \`type\` varchar(64) NOT NULL,
    \`title\` varchar(255) NOT NULL,
    \`content\` text NOT NULL,
    \`link\` varchar(255) DEFAULT NULL,
    \`readAt\` timestamp NULL DEFAULT NULL,
    \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    KEY \`user_notifications_user_idx\` (\`userId\`, \`createdAt\`)
  ) DEFAULT CHARSET=utf8mb4`,
  push_subscriptions: `CREATE TABLE IF NOT EXISTS \`push_subscriptions\` (
    \`id\` int NOT NULL AUTO_INCREMENT,
    \`userId\` int NOT NULL,
    \`endpoint\` varchar(768) NOT NULL,
    \`p256dh\` varchar(255) NOT NULL,
    \`auth\` varchar(255) NOT NULL,
    \`createdAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`push_subscriptions_endpoint_unique\` (\`endpoint\`)
  ) DEFAULT CHARSET=utf8mb4`,
  app_settings: `CREATE TABLE IF NOT EXISTS \`app_settings\` (
    \`settingKey\` varchar(100) NOT NULL,
    \`settingValue\` text NOT NULL,
    \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`settingKey\`)
  ) DEFAULT CHARSET=utf8mb4`,
};

const NEW_USER_COLUMNS: Record<string, string> = {
  username: "ALTER TABLE `users` ADD COLUMN `username` varchar(64) DEFAULT NULL",
  passwordHash: "ALTER TABLE `users` ADD COLUMN `passwordHash` varchar(255) DEFAULT NULL",
  mustChangePassword: "ALTER TABLE `users` ADD COLUMN `mustChangePassword` int NOT NULL DEFAULT 0",
  sessionVersion: "ALTER TABLE `users` ADD COLUMN `sessionVersion` int NOT NULL DEFAULT 0",
  removedAt: "ALTER TABLE `users` ADD COLUMN `removedAt` timestamp NULL DEFAULT NULL",
};

export async function upgradeSchema(pool: Pool) {
  const [tableRows] = await pool.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()"
  );
  const tables = new Set((tableRows as { name: string }[]).map(row => row.name));
  if (!tables.has("users")) {
    console.warn("[Schema] The database has no app tables yet. Open /setup on the site to load the Manus export (see DEPLOY.md).");
    return { ready: false };
  }

  for (const [name, ddl] of Object.entries(NEW_TABLES)) {
    if (!tables.has(name)) {
      await pool.query(ddl);
      console.log(`[Schema] Created table ${name}`);
    }
  }

  const [columnRows] = await pool.query(
    "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'"
  );
  const columns = new Set((columnRows as { name: string }[]).map(row => row.name));
  for (const [name, ddl] of Object.entries(NEW_USER_COLUMNS)) {
    if (!columns.has(name)) {
      await pool.query(ddl);
      console.log(`[Schema] Added users.${name}`);
    }
  }

  const [indexRows] = await pool.query(
    "SELECT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'"
  );
  const indexes = new Set((indexRows as { name: string }[]).map(row => row.name));
  if (!indexes.has("users_username_unique")) {
    await pool.query("ALTER TABLE `users` ADD UNIQUE INDEX `users_username_unique` (`username`)");
    console.log("[Schema] Added unique index on users.username");
  }
  return { ready: true };
}
