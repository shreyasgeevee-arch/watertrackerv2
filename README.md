# 💧 Water Tracker

A personal water-sip tracker. Tap an **NFC sticker** with your iPhone → an Apple
Shortcut hits your API → **1 tap = 1 liter** logged → a polished dark, glassy
analytics dashboard shows your intake, streaks, refill patterns, and a
GitHub-style consistency heatmap.

- **Next.js 14 (App Router, JavaScript)** — UI + API in one project
- **Neon** (serverless Postgres) via `@neondatabase/serverless`
- **API:** Next.js Route Handlers under `app/api/` (no separate backend server)
- **Charts:** `recharts`
- **Deploy:** Vercel, imported from GitHub

> ⚠️ **No authentication.** Both API endpoints are open — anyone who knows your
> URL can read and write your water logs. That's by design for this personal
> project; don't put anything sensitive behind it.

---

## 1. Create a Neon project & get the pooled connection string

1. Go to <https://neon.tech> and sign up / log in (free tier is plenty).
2. **Create a project** (any name, e.g. `water-tracker`). Neon creates a default
   database called `neondb`.
3. On the project **Dashboard**, find **Connection Details** (or the **Connect**
   button).
4. **Copy the _pooled_ connection string.** Make sure the host contains
   **`-pooler`** — e.g. `ep-cool-name-123456-pooler.us-east-2.aws.neon.tech`.
   There is usually a **"Pooled connection"** toggle/checkbox — turn it on.
   Keep `?sslmode=require` at the end. It looks like:

   ```
   postgresql://neondb_owner:AbC123xyz@ep-cool-name-123456-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```

   The pooled string is what works reliably from serverless functions
   (Vercel/Next.js route handlers), so always use the `-pooler` one here.

> You **do not** need to run any SQL. The app auto-creates the `water_logs`
> table and its index on the first request. (A reference `schema.sql` is
> included if you ever want to create it by hand.)

---

## 2. Fill in `.env`

Copy the example and paste your real pooled string:

```bash
cp .env.example .env
```

Then edit `.env`:

```
DATABASE_URL="postgresql://neondb_owner:...-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require"
ML_PER_TAP=1000
```

- `DATABASE_URL` — your Neon **pooled** string (must contain `-pooler`, keep `sslmode=require`).
- `ML_PER_TAP` — milliliters per tap. `1000` means **1 tap = 1 L**.

`.env` is gitignored, so your secret never gets committed.

---

## 3. Run locally

There is **no separate backend server** — the API lives inside Next.js as route
handlers, so one command runs everything.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. Click **“+ Log 1 L”** to add a liter; the
dashboard auto-refreshes every 30 seconds. To test the raw API:

```bash
# Log one full tap (empty body = 1 L)
curl -X POST http://localhost:3000/api/log

# Log a custom amount
curl -X POST http://localhost:3000/api/log \
  -H "Content-Type: application/json" \
  -d '{"amount_ml": 500, "source": "bottle"}'

# Read the dashboard data
curl "http://localhost:3000/api/stats?tz=Asia/Kolkata&goal=3000"
```

Production build (optional sanity check):

```bash
npm run build && npm start
```

---

## 4. Deploy to Vercel from GitHub

1. **Push this project to a GitHub repo.**

   ```bash
   git add -A
   git commit -m "Water Tracker"
   git branch -M main
   git remote add origin https://github.com/<you>/water-tracker.git
   git push -u origin main
   ```

   (`.env` is gitignored — your secret is not pushed.)

2. Go to <https://vercel.com>, **Add New → Project**, and **import** the GitHub
   repo. Vercel auto-detects Next.js — no build settings to change.

3. Before (or right after) deploying, add **Environment Variables** in
   **Project → Settings → Environment Variables**:

   | Name           | Value                                             |
   | -------------- | ------------------------------------------------- |
   | `DATABASE_URL` | your Neon **pooled** connection string            |
   | `ML_PER_TAP`   | `1000`                                             |

   Add them for **Production** (and Preview/Development if you want). If you
   added them after the first deploy, hit **Redeploy**.

4. Your app is now live at `https://<your-app>.vercel.app`. The log endpoint you
   give the Shortcut is:

   ```
   https://<your-app>.vercel.app/api/log
   ```

---

## 5. iPhone NFC + Apple Shortcut setup

You'll (a) build a shortcut that calls the API, then (b) wire an NFC sticker to
run it automatically on tap.

### A. Build the “Log Water” shortcut

1. Open the **Shortcuts** app → **+** (new shortcut).
2. Add action **Get Contents of URL**.
3. Set **URL** to your live endpoint:
   `https://<your-app>.vercel.app/api/log`
4. Tap **Show More** on that action:
   - **Method:** `POST`
   - **Request Body:** `JSON`
   - Tap **Add new field** → type **Text**, key `source`, value `nfc`.
     *(The body is optional — even an empty POST logs 1 L — but sending
     `source: nfc` tags the tap so it shows the cyan “nfc” pill in the app.)*
5. *(Optional, nice touch)* add a **Show Notification** action below it with text
   **`💧 +1 L logged`**.
6. Name the shortcut **Log Water** and save.
7. Test it: run the shortcut once — you should see the notification, and a new
   `nfc` tap should appear on your dashboard within ~30s.

### B. Wire the NFC sticker (runs on tap, no app open needed)

1. In **Shortcuts**, go to the **Automation** tab (bottom).
2. **+ → Create Personal Automation → NFC**.
3. Tap **Scan**, then hold the top-back of your iPhone to the NFC sticker to
   register it. Give the tag a name (e.g. `Water bottle`).
4. For the action, choose **Run Shortcut → Log Water**.
5. On the next screen:
   - **Run Immediately:** **ON**
   - **Ask Before Running:** **OFF**
   
   This makes a single tap log instantly with no prompt.
6. Done. Now tapping the sticker logs **1 L** automatically.

> **NFC works on iPhone XS and newer.** Hold the **top-back** of the phone to the
> sticker; the phone does **not** need to be unlocked into any app — the
> automation fires from the lock screen / background.

---

## 6. “1 tap = 1 L”, and adding a second bottle size

**Where 1 L comes from:** each tap posts to `/api/log` with no amount, so the
server logs `ML_PER_TAP` milliliters. `ML_PER_TAP=1000` → 1000 ml → **1 L per
tap**. Change that env var (locally in `.env`, and in Vercel’s settings) to
change what a bare tap is worth, e.g. `ML_PER_TAP=750`.

**Different bottle on a second sticker:** the POST body accepts an explicit
`amount_ml`, which overrides the default. To make a half-liter sticker:

1. Duplicate the **Log Water** shortcut → rename it **Log 500 ml**.
2. In its **Get Contents of URL** action, add another JSON field:
   - key `amount_ml`, value `500` (choose **Number**).
   - (Keep `source` = `nfc`.)
3. Create a second **NFC automation** pointing at **Log 500 ml** for a different
   sticker.

Equivalent raw request:

```bash
curl -X POST https://<your-app>.vercel.app/api/log \
  -H "Content-Type: application/json" \
  -d '{"amount_ml": 500, "source": "nfc"}'
```

The app clamps `amount_ml` to a sane 1 ml – 100 L range and rounds it to an
integer, so a stray value can’t corrupt your stats.

---

## API reference

### `POST /api/log`
Body is **optional** JSON `{ "amount_ml"?: number, "source"?: string }`.
Empty body ⇒ logs `ML_PER_TAP`. Returns:

```json
{ "ok": true, "logged": { "id": 1, "amount_ml": 1000, "source": "nfc", "logged_at": "..." }, "today_total_ml": 1000 }
```

### `GET /api/stats?tz=<IANA>&goal=<ml>`
`tz` defaults to `UTC` (invalid zones fall back to UTC); `goal` defaults to `3000`.
Returns `today`, `totals` (incl. `streak`, `avg_per_active_day_ml`), `daily`,
`by_hour`, `logs`, and echoes `tz`, `goal_ml`, `ml_per_tap`. All day/hour
bucketing is done in your timezone.

---

## Project structure

```
app/
  layout.jsx            # <html> shell, title, inline 💧 favicon
  page.jsx              # the dashboard (client component)
  globals.css           # dark glassy theme (CSS variables, no Tailwind)
  api/
    log/route.js        # POST (+ OPTIONS) — record water
    stats/route.js      # GET  (+ OPTIONS) — dashboard data
lib/
  db.js                 # neon sql client, ensureSchema(), applyCors(), ML_PER_TAP
  api.js                # client fetch helpers (fetchStats, logSip, timezone)
schema.sql              # reference DDL (auto-created at runtime anyway)
.env / .env.example     # DATABASE_URL, ML_PER_TAP
```
