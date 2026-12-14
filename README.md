# Data Workspace

A single-admin dashboard on top of Airtable: projects (Airtable bases), tables, typed columns, any number of rows, CSV and JSON export. React (Vite) front end, serverless API in `api/`. Built to deploy from GitHub to Vercel.

Design and plan: `docs/superpowers/specs/` (see "Revision 2") and `docs/superpowers/plans/`.

## How it maps to Airtable

| App | Airtable |
|---|---|
| Project | Base (created in `AIRTABLE_WORKSPACE_ID`, with a first table "Table 1") |
| Table | Table (primary text field "Name" is created automatically) |
| Column | Field: text, number, date, checkbox, single select. Other Airtable field types are hidden |
| Row | Record |

The Airtable token stays on the server. Every API route checks the admin session first.

## Run locally

```powershell
npm install
copy .env.example .env      # then edit .env
npm run hash-password -- "your-password-7+ chars"   # paste output into ADMIN_PASSWORD_HASH
npm run dev:api             # API on :3001
npm run dev                 # app on http://localhost:5173
npm test                    # tests run against an in-memory fake Airtable
```

With `AIRTABLE_TOKEN` empty, `dev:api` uses an in-memory fake Airtable so you can try the app without an account. Data is lost on restart.

## Check the real Airtable API (do this before relying on it)

The automated tests use a fake built from Airtable's documentation, so they cannot prove the real service behaves the same. With your token and workspace ID in `.env`:

```powershell
npx tsx scripts/airtable-smoke.ts
```

It creates one test base in your workspace (Airtable's API cannot delete bases, so delete it by hand afterwards) and prints PASS or FAIL for each assumption.

## Environment variables

| Name | Purpose |
|---|---|
| `ADMIN_EMAIL` | The one allowed sign-in email |
| `ADMIN_PASSWORD` | The sign-in password as plain text (simplest). If set, it is used instead of the hash |
| `ADMIN_PASSWORD_HASH` | Alternative to `ADMIN_PASSWORD`: `salt:hash` from `npm run hash-password`. Safer, because the password is not stored |
| `SESSION_SECRET` | 32+ random characters used to sign the session cookie |
| `AIRTABLE_TOKEN` | Personal access token with `schema.bases:read`, `schema.bases:write`, `data.records:read`, `data.records:write` |
| `AIRTABLE_WORKSPACE_ID` | Workspace where new project bases are created |

Set either `ADMIN_PASSWORD` or `ADMIN_PASSWORD_HASH`. Set these in Vercel under Project Settings, Environment Variables. Never commit real values.

## Deploy

1. Push this repository to GitHub.
2. In Vercel, import the repository (framework: Vite). Add the five environment variables above.
3. Deploy, then sign in with `ADMIN_EMAIL` and your password.

## Known limits (Airtable API)

- No deleting or renaming projects, tables or columns, and no column type changes: the API has no endpoint for them. Do these in Airtable.
- Paging is Previous and Next only, with no total row count (Airtable pages by cursor).
- Airtable allows 5 requests per second per base and 10 records per create request, so adding or importing rows runs at roughly 50 rows per second, in batches of 200. If Airtable answers 429, the app shows a message; wait about 30 seconds.
- Your Airtable plan's record limits apply. This project does not know your plan's limits.
- Exports are streamed and limited by the 60 second function time; very large tables (tens of thousands of rows) may not finish.
- Search looks across all supported columns using Airtable's formula filter.

## Other limits

- One shared login: no per-person audit trail. Rotating the password affects everyone.
- The login rate limit is in memory per serverless instance, so it slows guessing but is not a strict global cap.
- Vercel Hobby allows 12 functions; this app uses 8.
- No Value Global brand assets were provided, so styling is neutral. Replace the colours in `src/styles.css` when assets are available.
- Data sits in Airtable, a third party. Do not store real client data here until it has been approved for this use.
