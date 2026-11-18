# 10,000 Reasons — Operations Platform

Inventory, Utak reconciliation, portioning, stock requests, leaves, staff schedules,
Lab Student Promo and owner alerts for 10,000 Reasons Cafe.

React + Vite + Tailwind frontend, Express + tRPC backend, MySQL/TiDB via Drizzle.

- **Hosting setup:** see [DEPLOY.md](DEPLOY.md)
- **Sign-in:** staff username/password, or Google (optional)
- **Notifications:** declined stock requests → in-app bell, phone pop-up, email;
  owner alerts → emailed to `OWNER_EMAIL`
- **Backups:** Manage Users → Download backup (restorable `.sql`)

## Run locally

```bash
corepack enable
pnpm install
cp .env.example .env   # fill in DATABASE_URL and JWT_SECRET at minimum
pnpm dev               # http://localhost:3000
```

```bash
pnpm check   # type check
pnpm test    # 158 tests
pnpm build && pnpm start
```

The database schema lives in `drizzle/schema.ts`. New columns/tables are added on startup by
`server/_core/schemaUpgrade.ts` (additive only). Don't run `drizzle-kit migrate` against the live
database: its migration history from Manus is incomplete.
