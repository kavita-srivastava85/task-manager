# Discussions App

Web app for admin-provisioned employee discussions (works on laptop and mobile browsers).

## Keeping discussions when you redeploy

Render deletes the web service's local files on every redeploy, and a free web service also loses those files whenever it sleeps. The app used to keep accounts, discussions, replies, and uploads in a SQLite file on that disk, so a UI redeploy wiped them.

Set the MySQL variables below to the AWS RDS database named `discussions` and the same redeploy keeps the data. Uploaded files are stored in that database too. On your own computer, leave those variables unset and the app keeps using a local SQLite file.

The app connects only to the database named in `MYSQL_DATABASE` (use `discussions`). It creates its tables there with `CREATE TABLE IF NOT EXISTS`.

### One-time setup

1. Open the web service [task-manager](https://dashboard.render.com/web/srv-dbvuds7lk1mc73bt68t0).
2. On the web service, open **Environment** and add these keys (placeholders only; put the real values in the Render dashboard, never in git):
   - `MYSQL_HOST` — RDS hostname
   - `MYSQL_PORT` — `3306`
   - `MYSQL_USER` — RDS user
   - `MYSQL_PASSWORD` — RDS password
   - `MYSQL_DATABASE` — `discussions`
3. Allow the Render service to reach RDS on port 3306 (security group / public accessibility).
4. Save. Render redeploys. Open https://task-manager-21jg.onrender.com/api/health and check that it says `"storage":"mysql"`.
5. After MySQL is confirmed, remove the old Postgres `DATABASE_URL` so the service no longer uses that database.

A `mysql://` `DATABASE_URL` also works if you prefer a single connection string. If MySQL env is unset and `DATABASE_URL` is still a Postgres URL, the app keeps the previous Postgres path so a deploy does not fall back to SQLite before the MySQL variables are in place.

Discussions created after the switch stay in MySQL. Posts that are only in Postgres or the old SQLite file are not copied across; copy anything you still need before relying on the new database.

A paid web service can instead attach a persistent disk mounted at `/var/data` and set `DATA_DIR=/var/data`. MySQL is the option that works while the web service stays on the free plan.

## Important: what link to share

`http://localhost:5173` only works on **your** computer.  
To let other employees open it on **any laptop or phone**, deploy once, then share the **public HTTPS URL** (for example `https://task-manager-xxxx.onrender.com`).

### Deploy / redeploy on Render

Live URL: **https://task-manager-21jg.onrender.com**

1. Open [https://dashboard.render.com](https://dashboard.render.com) and sign in.
2. Open the **task-manager** web service.
3. If it says **Suspended**, click **Resume**.
4. Click **Manual Deploy** → **Deploy latest commit** (branch `main`).
5. Wait until status is **Live**, then open https://task-manager-21jg.onrender.com
6. Share that URL with employees for laptop and mobile.

First-time setup (only if the service does not exist yet):
1. **New +** → **Blueprint** → connect `kavita-srivastava85/task-manager`
2. Apply `render.yaml`

Notes:
- Code on GitHub `main` is what Render builds.
- Free Render apps may sleep when idle; first open can take ~30–60 seconds.
- Prefer a strong `JWT_SECRET` (≥32 characters; Render can generate via `render.yaml`). If unset/weak, the app boots with an ephemeral in-memory secret (sessions reset on restart). Do not set `CLIENT_ORIGIN=*`; use the public HTTPS URL.
- First-boot account seeding is **opt-in via env only** (`DEFAULT_USER_PASSWORD` + `SEED_ACCOUNTS_JSON`). No passwords or mailboxes are hardcoded. Otherwise use the in-app **admin signup** on an empty database, then create employees from **Employees**.

### First login (empty database)

1. Open the app. The first page is **login**. Employees and the admin sign in with email and password.
2. While no admin exists, use the small **Create admin account** control at the bottom. That opens admin signup for the first admin (email + password).
3. After the admin account is created, the app shows login again. Sign in as that admin and create employee accounts on the **Employees** page.
4. Optional local seed: set `DEFAULT_USER_PASSWORD` (min 12 chars) and `SEED_ACCOUNTS_JSON` before first boot — see `server/.env.example`.

## Local development (your machine only)

```bash
cd task-manager
cp server/.env.example server/.env
# Edit server/.env: set a strong JWT_SECRET (32+ random characters)
npm run install:all
npm run dev:server   # http://localhost:4000
npm run dev:client   # http://localhost:5173
```

Open **http://localhost:5173** locally.

### Email validation and password reset

- Creating an admin (first signup) or employee account requires a **valid email** format (`name@domain.tld`). Clearly invalid addresses are rejected.
- Profile editing updates name/photo only (not email). Email is set at account creation.
- **Forgot password** looks up the account by email, immediately generates a 6-digit verification code, and emails it to that registered address (no extra confirmation step). The user then enters the code and sets a new password.
- **Production mail (Render):** set these env vars on the web service — **required:** `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`; **optional:** `SMTP_PORT` (default `587`), `SMTP_SECURE` (`true` for port 465), `APP_URL` (public HTTPS URL so the email can include a reset link). When SMTP is configured, submit → real send; delivery failure returns an error (no fake success). The code is never returned in the API body. If `SMTP_HOST` is missing in production (`NODE_ENV=production` or Render), forgot-password returns **503** with a clear configuration error instead of stubbing.
- **Local/dev without SMTP:** leave `SMTP_HOST` unset. The server stubs mail (logs the message) and may include `devCode` in the forgot-password response so you can finish the reset flow without a mailbox.

### How to use

1. Open the app and sign in on the login page.
2. First time only: **Create admin account** at the bottom of login, then sign in as that admin.
3. Create employee logins and share email + password.
4. Employees sign in on the same login page.
5. Discussions are shared across admin and employees.
