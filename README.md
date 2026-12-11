# Data Workspace

A single-admin, Airtable-style dashboard: projects, tables with typed columns, any number of rows, CSV and JSON export. React (Vite) front end, serverless API in `api/`, Postgres storage. Built to deploy from GitHub to Vercel.

Design and plan: `docs/superpowers/specs/` and `docs/superpowers/plans/`.

## Run locally

```powershell
npm install
copy .env.example .env      # then edit .env
npm run hash-password -- "your-password-12+chars"   # paste output into ADMIN_PASSWORD_HASH
npm run dev:api             # API on :3001 (file database in .data/ if DATABASE_URL is empty)
npm run dev                 # app on http://localhost:5173
npm test                    # unit and API tests (in-process Postgres, no setup needed)
```

## Environment variables

| Name | Purpose |
|---|---|
| `ADMIN_EMAIL` | The one allowed sign-in email |
| `ADMIN_PASSWORD_HASH` | `salt:hash` from `npm run hash-password` (never the password itself) |
| `SESSION_SECRET` | 32+ random characters used to sign the session cookie |
| `DATABASE_URL` | Postgres connection string (server side only) |

Set these in Vercel under Project Settings, Environment Variables. Never commit real values.

## Database setup

Run `db/schema.sql` once on the production database (Supabase SQL editor, Neon console, or `psql`). The schema enables row level security with no policies, so Supabase's public API keys cannot read the tables; only the server's connection string can.

## Deploy

1. Push this repository to GitHub.
2. In Vercel, import the repository (framework: Vite). Add the four environment variables above.
3. Deploy, then sign in with `ADMIN_EMAIL` and your password.

## Known limits

- One shared login: no per-person audit trail. Rotating the password affects everyone.
- The login rate limit is in memory per serverless instance, so it slows guessing but is not a strict global cap.
- Vercel Hobby allows 12 functions; this app uses 8.
- Large imports run in batches of 500 rows; a failure part-way keeps the batches already saved.
- No Value Global brand assets were provided, so styling is neutral. Replace the colours in `src/styles.css` when assets are available.
- Do not store real client data here until it has been approved for this use.
