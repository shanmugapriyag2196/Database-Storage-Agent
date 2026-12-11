# Database Storage Dashboard: Design

Date: 2026-12-11. Status: awaiting approval.

## Intent
A self-built, Airtable/Supabase-style dashboard where the owner creates multiple projects, each with multiple tables, adds any number of rows, and exports data. Signed-in access is limited to one shared super admin account. Code lives on GitHub and deploys to Vercel.

## Goals
- Projects, each containing tables; tables have user-defined columns and any number of rows.
- Column types: text, number, date, checkbox, single-select.
- Add, edit, delete rows in an editable grid; bulk add by pasting or CSV import.
- Handles large row counts through server-side pagination (100 rows per page), search and sort.
- Export: CSV per table, JSON per table, and one JSON file per whole project.
- Sign-in page only. No sign-up, no password reset, no Supabase Auth, no Airtable login.
- One super admin identity (email plus password) held as Vercel environment variables.

## Non-goals
Multiple users or roles, sharing, formulas, linked records, real-time collaboration, per-table real Postgres tables, SSO, email sending of any kind.

## Anti-goals (failure even if it works)
- Any data endpoint reachable without a valid session.
- Database credentials or the admin password exposed to the browser or the repository.

## Constraints
- Stack: React (Vite) front end, TypeScript serverless functions on Vercel. Follows the user's default React stack.
- Value Global confidentiality: no real client data in code, seed data or the repo. Client data entered later needs approval before use.
- VG brand assets were not provided. The UI uses a neutral internal-tool style, and this is flagged.

## Approaches considered
1. JSON rows in fixed Postgres tables (chosen): simple, safe, scales to hundreds of thousands of rows with pagination.
2. Real Postgres table per user table: faster SQL, but needs runtime schema changes and elevated database rights. Rejected as risky and complex.
3. Existing tool (NocoDB, Baserow): fastest, but cannot run on Vercel and is not the user's own product. Rejected.
4. Airtable or Supabase Auth as the user-facing layer: rejected by the user.

## Design
**Authentication (my call):** The app signs in the single admin itself. A login function compares the submitted email and password against `ADMIN_EMAIL` and a salted password hash in `ADMIN_PASSWORD_HASH`, using a constant-time check. On success it sets an httpOnly, secure, SameSite=Strict cookie holding a signed token (`SESSION_SECRET`, 12 hour expiry). Every API function verifies the cookie. Failed logins are rate limited.

**Storage (my call):** A hosted Postgres database reached only from serverless functions using `DATABASE_URL`. The browser never talks to the database. Supabase's Postgres may be used purely as a raw database (no Supabase Auth or client SDK), consistent with the default stack; Neon via Vercel is the alternative.

**Tables:**
- `projects(id, name, description, created_at)`
- `tables(id, project_id, name, position, created_at)`
- `columns(id, table_id, name, type, options, position)`
- `rows(id, table_id, data jsonb, position, created_at, updated_at)` with an index on `table_id`

**Screens:** Sign in; Projects list; Project page listing tables; Table grid with add column, add/edit/delete row, import CSV, search, sort, pagination, and export buttons.

**Export:** Streamed from the server so large tables do not exhaust memory.

**Deployment:** GitHub repository, then a Vercel project with the environment variables above. Creating the repository, pushing, and deploying each need the user's confirmation at that moment.

## Risks and trade-offs
- A shared login means no per-person audit trail, and rotating the password affects everyone.
- JSON storage is slower than real tables for complex filters on very large tables.
- Vercel function time limits constrain very large imports and exports; imports are batched.

## Left to the builder
Exact visual styling, grid component choice, import batching size, and test layout.

## Revision 2 (2026-12-11): Airtable as the data store

Requested by the user after the Postgres version was built. The user accepted the limits below.

**Mapping:** project = Airtable base (created via the Meta API in `AIRTABLE_WORKSPACE_ID`, with a first table "Table 1"); table = Airtable table; column = field; row = record. Every table has a primary text field "Name" (Airtable requires one). Column types map to singleLineText, number (precision 8), date (ISO), checkbox, singleSelect. Fields of other Airtable types are hidden.

**Auth is unchanged** (single admin, signed cookie). Storage credentials move to `AIRTABLE_TOKEN` and `AIRTABLE_WORKSPACE_ID`; `DATABASE_URL` is dropped. The token stays server side.

**Limits accepted:** no deleting projects, tables or columns (no API endpoint found); no project rename; Previous and Next paging only, no total row count; 5 requests per second per base, so bulk adds and imports are slow and run in batches of 200 rows (Airtable accepts 10 records per request); no column type change or rename; Airtable plan record limits apply; HTTP 429 is reported to the user rather than retried (Airtable asks for a 30 second wait).

**Search** uses `filterByFormula` across all supported fields; **sort** uses Airtable's `sort` parameter.

**Not verified against real Airtable:** automated tests use an in-memory fake built from Airtable's documentation. `scripts/airtable-smoke.ts` lets the owner check the real API with their own token.
