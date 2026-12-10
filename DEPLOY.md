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

## 2. Load the data from Manus — done later, in the browser

No tools needed. After step 4 the site has a one-time **/setup** page (see step 4).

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
| `APP_URL` | `https://tenthousand-reasons.onrender.com` (use the address Render shows) |
| `OWNER_EMAIL` | your Google email — always Manager; owner alerts are emailed here |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from step 6 (can be left blank at first) |
| `SMTP_USER` / `SMTP_PASS` | from step 5 (can be left blank at first) |

`JWT_SECRET` and `SETUP_TOKEN` are generated automatically.

**Load your data and create your login (one time):**
1. In Render → your service → **Environment**, copy the value of `SETUP_TOKEN`.
2. Open `https://tenthousand-reasons.onrender.com/setup`.
3. Paste the setup code, choose `database_dump.sql` from the newest Manus database export,
   and type the username and password you want for yourself.
4. Press **Load data**. When it says *Done*, sign in with that username.

The setup page only works on an empty database. Once data is loaded it shows
"Setup is finished" and can't overwrite anything. If a load fails, nothing is kept, so
you can just try again.

## 5. Email — sent from your Gmail through Google Apps Script (about 10 min)

Render's free plan blocks normal email sending (SMTP), so the site hands each email to a
small script in your Google account, which sends it from your Gmail.

1. Render → service → **Environment** → **Edit** → add `MAIL_WEBHOOK_SECRET` and click
   **Generate** for its value. Copy that value. (Don't save yet.)
2. Open **script.google.com** (signed in to the Gmail that should send) → **New project**.
   Delete what's there and paste the contents of `docs/gmail-mail-script.gs`.
   Replace `PASTE_THE_SAME_SECRET_AS_MAIL_WEBHOOK_SECRET_HERE` with the secret (keep the quotes). Save.
3. Choose the function **testSend** → **Run** → allow the permissions (if Google says it
   isn't verified: **Advanced → Go to … (unsafe)** — it's your own script). Check your inbox.
4. **Deploy → New deployment →** type **Web app** · Execute as **Me** · Who has access
   **Anyone** → **Deploy** → copy the **Web app URL** (ends in `/exec`).
5. Back in Render: add `MAIL_WEBHOOK_URL` = that URL → **Save, rebuild, and deploy**.

Gmail allows about 100 emails a day this way — plenty for resets, declines and owner alerts.
If you ever change the secret, update it in both places.

## 6. "Sign in with Google" (about 10 min)

1. **console.cloud.google.com** → create a project "10000 Reasons Ops".
2. **APIs & Services → OAuth consent screen**: External; app name "10,000 Reasons Operations";
   your email as support/developer contact. Then **Publish app** so any staff Google account can sign in.
   Only name/email are requested, so Google doesn't need to review it.
3. **Credentials → Create credentials → OAuth client ID** → *Web application*.
   **Authorized redirect URI:** `https://tenthousand-reasons.onrender.com/api/auth/google/callback`
4. Copy the Client ID and Client secret into Render (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
   The "Sign in with Google" button appears automatically.

Existing Manus users who signed in with Google are matched by email and keep their role.

### Owner forgot the password
- With email set up (step 5): sign-in page → **Forgot your password?** → type the owner email →
  open the link (valid 30 minutes, works once) → choose username and password.
- Without email: Render → Environment → add `OWNER_LOGIN_RESET` = `username:newpassword`, deploy,
  sign in, then delete the setting and save.

## 7. Keep it awake during cafe hours (optional, 5 min)

The free plan sleeps after 15 minutes of no visits; the next visit waits about a minute.
Render's 750 free hours a month are **shared by all your free services** (including the
check-in app), so only keep it awake during working hours:

1. Free account at **cron-job.org** → new cron job.
2. URL `https://tenthousand-reasons.onrender.com/healthz`, every **10 minutes**, only during
   cafe hours (e.g. 6:00–22:00, Asia/Manila).

## 8. Staff accounts

- **Google users** — just tap "Sign in with Google".
- **Others** — Manage Users → **Add staff login** (username + password, approved right away).
- **Forgot password** — Manage Users → 🔑 → give them the temporary password. They choose
  their own when they sign in, and they're signed out on other devices. No new account needed.
- **Phone pop-ups** — each staff member taps the 🔔 → **Turn on phone pop-ups** once per phone.
  iPhone: first Share → **Add to Home Screen**, open from the Home Screen icon, then turn on.

## 9. Switch-over day

The export is a snapshot. To bring over everything entered on Manus since then:

1. Tell staff to stop using the Manus site.
2. Take a **fresh Database Export** in Manus.
3. Empty the TiDB database (`DROP DATABASE cafe_ops; CREATE DATABASE cafe_ops;` in the SQL Editor),
   then open `/setup` again and load the new file.
4. Share the new link with staff. Keep Manus for a week as a fallback, then retire it.

## 10. Backups (weekly, 1 min)

Manage Users → **Download backup** → save the `.sql` file to Google Drive.
To restore: empty the database, then load the backup file at `/setup` (same as first setup).

---

### Free-plan limits worth knowing
- Render free: sleeps after 15 idle minutes (about 1 minute to wake); 750 hours/month per account.
- TiDB Cloud Starter free: 5 GiB storage and 50M request units per month per cluster. This app
  uses a tiny fraction (~13 MB). Leave the spending limit at $0 so it can never charge you.
