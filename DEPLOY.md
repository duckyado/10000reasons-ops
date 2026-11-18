# Moving 10,000 Reasons Operations off Manus — setup guide

Free setup: **GitHub** (code) → **Render** (runs the site) → **TiDB Cloud** (database).
Gmail sends the emails. Google Cloud provides "Sign in with Google".

Keep the Manus version running until step 9. Nothing here changes it.

---

## 1. Database — TiDB Cloud (about 5 min)

1. In TiDB Cloud, create a **new free Starter cluster** just for the cafe (separate from the
   check-in app, so each gets its own free allowance). Region: **Singapore (ap-southeast-1)**.
2. Open the cluster → **SQL Editor**, run:
   ```sql
   CREATE DATABASE cafe_ops;
   ```
3. Click **Connect** → choose database `cafe_ops` → generate a password → copy the
   connection string. It looks like
   `mysql://xxxx.root:PASSWORD@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/cafe_ops`
   Keep it private — it is the key to all the data.

## 2. Load the data from Manus (about 2 min)

Use the newest **Database Export** from Manus (`database_dump.sql` inside the zip). From the
project folder on a computer with Node.js 20+:

```bash
pnpm install
DATABASE_URL="(connection string from step 1)" pnpm db:import path/to/database_dump.sql
```

It prints `Done: 32 tables, … rows`. It refuses to run if the database already has tables,
so it can never overwrite anything. (Claude can run this step for you.)

## 3. Code — GitHub (about 3 min)

Create a **private** repository (e.g. `duckyado/10000reasons-ops`) and upload this folder.
Never upload `.env` files, `.sql` files or export zips — they're blocked by `.gitignore`.

## 4. Site — Render (about 10 min)

1. Render → **New → Blueprint** → pick the repo. It reads `render.yaml` and creates
   `10000reasons-ops` on the **Free** plan in Singapore.
2. Fill in the settings it asks for:

| Setting | Value |
|---|---|
| `DATABASE_URL` | connection string from step 1 |
| `APP_URL` | `https://10000reasons-ops.onrender.com` (use the address Render shows) |
| `OWNER_EMAIL` | your Google email — always Manager; owner alerts are emailed here |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from step 6 (can be left blank at first) |
| `SMTP_USER` / `SMTP_PASS` | from step 5 (can be left blank at first) |

`JWT_SECRET` is generated automatically. After the first deploy, open the site: you should
see the sign-in page. The first start adds the new tables (notifications, staff logins).

**To get in the first time** (before Google is set up), give your own account a staff login:

```bash
DATABASE_URL="(connection string)" pnpm set-login your.email@gmail.com jus "a-strong-password"
```

## 5. Email — Gmail App Password (about 5 min)

Best: make a dedicated Gmail for the cafe (e.g. `10000reasons.ops@gmail.com`).

1. In that Google account, turn on **2-Step Verification**.
2. Go to **myaccount.google.com/apppasswords** → create one named "Cafe app".
3. Put the Gmail address in `SMTP_USER` and the 16-letter password in `SMTP_PASS` on Render.

Sends: decline emails to staff who have an email on their account, and owner alerts to `OWNER_EMAIL`.
If it isn't set up, everything else still works (the bell and phone pop-ups don't need email).

## 6. "Sign in with Google" (about 10 min)

1. **console.cloud.google.com** → create a project "10000 Reasons Ops".
2. **APIs & Services → OAuth consent screen**: External; app name "10,000 Reasons Operations";
   your email as support/developer contact. Then **Publish app** so any staff Google account can sign in.
   Only name/email are requested, so Google doesn't need to review it.
3. **Credentials → Create credentials → OAuth client ID** → *Web application*.
   **Authorized redirect URI:** `https://10000reasons-ops.onrender.com/api/auth/google/callback`
4. Copy the Client ID and Client secret into Render (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
   The "Sign in with Google" button appears automatically.

Existing Manus users who signed in with Google are matched by email and keep their role.

## 7. Keep it awake during cafe hours (optional, 5 min)

The free plan sleeps after 15 minutes of no visits; the next visit waits about a minute.
Render's 750 free hours a month are **shared by all your free services** (including the
check-in app), so only keep it awake during working hours:

1. Free account at **cron-job.org** → new cron job.
2. URL `https://10000reasons-ops.onrender.com/healthz`, every **10 minutes**, only during
   cafe hours (e.g. 6:00–22:00, Asia/Manila).

## 8. Staff accounts

- **Google users** — just tap "Sign in with Google".
- **Others** — Manage Users → **Add staff login** (username + password, approved right away).
- **Forgot password** — Manage Users → ✏️ → type a new password.
- **Phone pop-ups** — each staff member taps the 🔔 → **Turn on phone pop-ups** once per phone.
  iPhone: first Share → **Add to Home Screen**, open from the Home Screen icon, then turn on.

## 9. Switch-over day

The export is a snapshot. To bring over everything entered on Manus since then:

1. Tell staff to stop using the Manus site.
2. Take a **fresh Database Export** in Manus.
3. Empty the TiDB database (`DROP DATABASE cafe_ops; CREATE DATABASE cafe_ops;`) and repeat step 2
   with the new file. Then in Render: **Manual Deploy → Restart service**.
4. Share the new link with staff. Keep Manus for a week as a fallback, then retire it.

## 10. Backups (weekly, 1 min)

Manage Users → **Download backup** → save the `.sql` file to Google Drive.
To restore: empty database → `pnpm db:import that-file.sql` (same as step 2).

---

### Free-plan limits worth knowing
- Render free: sleeps after 15 idle minutes (about 1 minute to wake); 750 hours/month per account.
- TiDB Cloud Starter free: 5 GiB storage and 50M request units per month per cluster. This app
  uses a tiny fraction (~13 MB). Leave the spending limit at $0 so it can never charge you.
