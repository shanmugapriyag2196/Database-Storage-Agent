# Database Storage Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single-admin, Airtable-style dashboard with projects, tables, user-defined columns, unlimited rows, and CSV/JSON export, deployed from GitHub to Vercel.

**Architecture:** Vite React front end plus TypeScript serverless functions under `api/`. The functions sign in the one admin (cookie session) and talk to Postgres with `DATABASE_URL`; the browser never sees database or admin secrets. Rows are stored as JSON in fixed tables.

**Tech Stack:** React 18, Vite, TypeScript, react-router-dom, `pg`, Node `crypto` (scrypt, HMAC), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-database-dashboard-design.md`

## Global Constraints

- Sign-in page only: no sign-up, no password reset, no Supabase Auth, no Airtable.
- Admin identity from env vars `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`; session signed with `SESSION_SECRET`; cookie httpOnly, Secure, SameSite=Strict, 12 hour expiry.
- Database reached only from `api/` using `DATABASE_URL`.
- Column types: `text`, `number`, `date`, `checkbox`, `select`.
- Pagination: 100 rows per page.
- Export: CSV per table, JSON per table, one JSON per project.
- No real client data in code, seeds or tests. No secrets in the repo.
- Creating the GitHub repo, pushing, and deploying each require explicit user confirmation first.

## Review Focus

- Wrong password, unknown email, or missing env vars: always the same 401, never a crash or a hint which part failed.
- CSV cells containing commas, quotes, newlines or unicode round-trip intact; cells starting with `=`, `+`, `-`, `@` are prefixed with `'` on export.
- Row values that do not match the column type are rejected with 400, not stored.
- Importing a CSV with more columns or rows than expected, or empty lines, does not fail halfway (all-or-nothing per batch).
- Exporting an empty table gives a header-only CSV and `[]` JSON.
- Deleting a project or table removes its columns and rows (cascade).

---

### Task 1: Scaffold, schema, config

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vercel.json`, `index.html`, `src/main.tsx`, `db/schema.sql`, `.env.example`, `.gitignore`, `README.md`, `scripts/hash-password.mjs`
- Test: `tests/schema.test.ts`

**Interfaces:**
- Produces: schema tables `projects`, `tables`, `columns`, `rows` as in the spec (all child FKs `ON DELETE CASCADE`); `node scripts/hash-password.mjs <password>` prints `salt:hash` (hex) compatible with Task 2's `verifyPassword`.

- [ ] **Step 1:** Write `tests/schema.test.ts` asserting `db/schema.sql` contains the four `CREATE TABLE` statements and `ON DELETE CASCADE` three times.
- [ ] **Step 2:** Run `npx vitest run tests/schema.test.ts`; expect FAIL (file missing).
- [ ] **Step 3:** Create the scaffold files and `db/schema.sql`; `.env.example` lists `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `DATABASE_URL` with placeholder values only.
- [ ] **Step 4:** Run `npx vitest run` and `npm run build`; expect PASS and a successful build.
- [ ] **Step 5:** Commit `chore: scaffold app and schema`.

### Task 2: Authentication library and endpoints

**Files:**
- Create: `api/_lib/auth.ts`, `api/_lib/ratelimit.ts`, `api/auth/login.ts`, `api/auth/logout.ts`, `api/auth/me.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Produces in `auth.ts`: `hashPassword(pw: string): string` (`salt:hash`), `verifyPassword(pw: string, stored: string): boolean` (constant time), `signSession(email: string, secret: string, now?: number): string`, `verifySession(token: string, secret: string, now?: number): { email: string } | null`, `requireAuth(req): { email: string } | null`.
- Produces in `ratelimit.ts`: `isLimited(key: string): boolean`, `recordFailure(key: string): void` (5 failures per 15 minutes per IP).

- [ ] **Step 1:** Write tests: correct password verifies; wrong password fails; tampered token returns null; token older than 12 hours returns null; `verifyPassword` with a malformed stored value returns false; sixth failure from one key is limited.
- [ ] **Step 2:** Run `npx vitest run tests/auth.test.ts`; expect FAIL.
- [ ] **Step 3:** Implement with `crypto.scryptSync` and `crypto.timingSafeEqual`; sessions are `base64url(payload).base64url(hmac-sha256)`. Login returns the same 401 body for any failure, including missing env vars. Cookie flags per Global Constraints.
- [ ] **Step 4:** Run the tests; expect PASS.
- [ ] **Step 5:** Commit `feat: single admin authentication`.

### Task 3: Projects and tables API

**Files:**
- Create: `api/_lib/db.ts`, `api/_lib/http.ts`, `api/projects/index.ts`, `api/projects/[id].ts`, `api/tables/index.ts`, `api/tables/[id].ts`
- Test: `tests/projects.test.ts` (against a test Postgres via `TEST_DATABASE_URL`)

**Interfaces:**
- Produces: `query(text: string, params?: unknown[])` in `db.ts`; `withAuth(handler)` in `http.ts` returning 401 when `requireAuth` is null. Routes: `GET/POST /api/projects`, `PATCH/DELETE /api/projects/:id`, `GET/POST /api/tables?projectId=`, `PATCH/DELETE /api/tables/:id`. JSON shapes: `{id, name, description?, created_at}` and `{id, project_id, name, position}`.

- [ ] **Step 1:** Tests: unauthenticated request returns 401; create then list project; empty name returns 400; deleting a project removes its tables.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement with parameterised SQL only and name length 1 to 100.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: projects and tables api`.

### Task 4: Columns and rows API

**Files:**
- Create: `api/_lib/validate.ts`, `api/columns/index.ts`, `api/columns/[id].ts`, `api/rows/index.ts`, `api/rows/[id].ts`, `api/rows/bulk.ts`
- Test: `tests/rows.test.ts`

**Interfaces:**
- Produces: `validateRow(columns: Column[], data: Record<string, unknown>): string | null` (error message or null). Routes: `GET/POST /api/columns?tableId=`, `PATCH/DELETE /api/columns/:id`; `GET /api/rows?tableId=&page=&q=&sort=&dir=` returning `{rows, total, page, pageSize: 100}`; `POST /api/rows`; `PATCH/DELETE /api/rows/:id`; `POST /api/rows/bulk` (`{tableId, rows[]}`, max 1000 per call, one transaction). Row data is keyed by column id.

- [ ] **Step 1:** Tests: number column rejects `"abc"`; checkbox needs boolean; select value must be in options; page 2 of 150 rows returns 50; search `q` filters on text; bulk insert of a bad row inserts none.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement; sort uses a whitelisted column id and `data->>` expression, never string-concatenated user input.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: columns and rows api`.

### Task 5: Export and CSV import

**Files:**
- Create: `api/_lib/csv.ts`, `api/export/table.ts`, `api/export/project.ts`
- Test: `tests/csv.test.ts`, `tests/export.test.ts`

**Interfaces:**
- Produces: `toCsv(headers: string[], rows: string[][]): string`, `parseCsv(text: string): string[][]`; `GET /api/export/table?id=&format=csv|json`, `GET /api/export/project?id=` (JSON with tables, columns, rows).

- [ ] **Step 1:** Tests: round-trip of `a,"b",c\nd` with commas, quotes, newline and unicode; `=SUM(1)` exports as `'=SUM(1)`; empty table gives header-only CSV and `[]`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement; exports read rows in batches of 5000 and write progressively; headers use column names, `Content-Disposition` filename sanitised.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: export and csv parsing`.

### Task 6: Front end shell and sign-in

**Files:**
- Create: `src/App.tsx`, `src/lib/api.ts`, `src/pages/Login.tsx`, `src/components/RequireAuth.tsx`, `src/styles.css`
- Test: `tests/login.test.tsx`

**Interfaces:**
- Produces: `api<T>(path: string, init?: RequestInit): Promise<T>` which redirects to `/login` on 401; routes `/login`, `/`, `/p/:projectId`, `/t/:tableId`.

- [ ] **Step 1:** Test: Login form submits email and password to `/api/auth/login` and shows "Incorrect email or password" on 401; visiting `/` unauthenticated redirects to `/login`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement with react-router; no sign-up or reset links. Neutral styling; VG brand assets missing is noted in the README.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: sign-in page and routing`.

### Task 7: Projects and tables pages

**Files:**
- Create: `src/pages/Projects.tsx`, `src/pages/Project.tsx`
- Test: `tests/projects-ui.test.tsx`

- [ ] **Step 1:** Tests: lists projects; creating a project adds it; deleting asks for confirmation first.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement list, create, rename, delete for projects and tables, including a project-level "Export JSON" button.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat: projects and tables ui`.

### Task 8: Table grid with import and export

**Files:**
- Create: `src/pages/Table.tsx`, `src/components/Grid.tsx`, `src/components/ImportCsv.tsx`
- Test: `tests/grid.test.tsx`

- [ ] **Step 1:** Tests: editing a cell sends `PATCH /api/rows/:id`; "Add rows" with N=25 sends 25 empty rows in one bulk call; pagination shows page 2; import maps CSV headers to columns and shows the count imported.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement the editable grid, add column dialog (name, type, select options), search, sort, pagination, CSV and JSON export buttons, and CSV import sent in batches of 500.
- [ ] **Step 4:** Run `npx vitest run` and `npm run build`; expect all PASS.
- [ ] **Step 5:** Commit `feat: table grid, import and export`.

### Task 9: Run locally and verify

- [ ] **Step 1:** Create a local `.env` from `.env.example` using a throwaway local password; never print it.
- [ ] **Step 2:** Run `npx vercel dev`; sign in; create a project, table, columns, 100+ rows; export CSV and JSON; confirm values.
- [ ] **Step 3:** Confirm every `/api/*` data route returns 401 with no cookie.

### Task 10: GitHub and Vercel (needs user confirmation at each step)

- [ ] **Step 1:** Ask the user to confirm the repo name and visibility, then create the GitHub repo and push.
- [ ] **Step 2:** Ask the user to confirm, then create the Vercel project linked to the repo. The user sets `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `DATABASE_URL` in Vercel; run `db/schema.sql` on the production database.
- [ ] **Step 3:** Deploy, then verify sign-in, create and export on the live URL.
