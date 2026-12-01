# Copilot Instructions

## Project summary

This repository is a static, browser-based assessment portal. The public frontend is published to GitHub Pages, while Supabase provides authentication, private exam content, PostgreSQL data, Edge Functions, and server-side scoring.

Do not confuse the legacy local exam files with the current production architecture. Student rosters, answer keys, private questions, photos, PINs, and result exports must remain out of the public GitHub Pages artifact.

## Schema, role, and documentation source of truth

- Before proposing or changing database schema, SQL migrations, RLS policies, or UI role-gating, read `docs/database-schema.md` and `docs/role-matrix.md`. Treat their table definitions, foreign keys, policies, role definitions, hierarchy, and permission boundaries as authoritative.
- Do not invent table or column names, roles, hierarchy, or permissions. If either required document is missing, incomplete, or conflicts with the implementation, stop before making assumptions and ask for clarification or authoritative documentation.
- Keep implementation and documentation aligned. If an approved change alters the schema or role model, update the relevant source-of-truth document as part of the change.
- Read the exact SQL and Edge Function implementation as supporting evidence, but do not infer undocumented permissions or roles from it.

## Tech stack

- HTML5 and CSS in the root and grade/admin directories.
- Vanilla JavaScript; no frontend framework or bundler.
- Supabase JS loaded in the browser from CDN.
- Supabase PostgreSQL, Auth, Storage, and Edge Functions.
- Supabase Edge Functions use Deno TypeScript.
- Node.js `.mjs` scripts are maintenance/conversion tools.
- PowerShell scripts support roster generation/import.
- Python's built-in HTTP server is used for local static hosting.
- SheetJS is loaded by relevant exam/admin pages for Excel exports.

There is no `package.json`, npm build, or frontend compilation step.

## Repository layout

- `index.html`, `leaderboards.html`, `style.css`: public entry and leaderboard pages.
- `grade7/` through `grade12/`: grade quiz pages. Grade 9 TLE is a subject of the Grade 9 quiz selected through `subject=tle`.
- `assets/shared-quiz.js`: shared student exam logic. Grade pages configure it with `window.QUIZ_CONFIG`.
- `assets/teacher-workspace.js`: teacher dashboard logic.
- `assets/supabase-client.js`: browser Supabase initialization and Edge Function invocation helper.
- `assets/theme.js`: shared theme behavior.
- `admin/index.html`, `admin/dashboard.html`, `admin/teacher-workspace.html`: admin and teacher pages.
- `supabase/schema.sql`: PostgreSQL tables, functions, policies, and role grants.
- `supabase/migrations/`: ordered local schema migrations; the initial migration is a local replay baseline, not evidence of remote deployment.
- `supabase/seed.sql`: disposable local test roster.
- `supabase/config.toml`: local Supabase CLI configuration.
- `supabase/functions/`: Deno Edge Functions.
- `supabase/functions/_shared/`: shared Deno helpers and tests.
- `tools/`: Node and Deno conversion/maintenance utilities.
- `scripts/`: PowerShell maintenance utilities.
- `private-json/`, roster CSVs, answer keys, source question files, student photos, and exports: private, ignored data. Never add them to the public frontend or GitHub Pages.

## Local commands

Run the static site from the repository root:

```powershell
start_server.bat
```

Or:

```powershell
python -m http.server 8000
```

Then open `http://localhost:8000`.

There is no install or frontend build command. Authenticated and data-backed local testing requires the Docker-backed Supabase stack and the separately served Edge Functions, or a configured hosted test project.

For Docker-backed Supabase testing:

```powershell
supabase start --exclude edge-runtime,logflare,vector
supabase functions serve --no-verify-jwt --env-file supabase/.env.local
python -m http.server 8000
```

Open `http://localhost:8000`. The browser client switches to the local Supabase API on localhost/127.0.0.1. Open Supabase Studio at `http://127.0.0.1:54323`.

Reset disposable local database state with:

```powershell
supabase db reset
```

Stop the local stack with:

```powershell
supabase stop
```

Convert term-aware VE exams with Node:

```powershell
node tools/convert-exams.mjs 1
node tools/convert-grade9-bank.mjs 1 "grade9/grade9-question bank.txt"
```

The Term argument must be `1`, `2`, or `3`.

Run the Deno roster parser test when changing shared roster code:

```powershell
deno test -A supabase/functions/_shared/student-roster_test.ts
```

Deploy Supabase functions with Supabase CLI syntax, for example:

```powershell
supabase functions deploy self-check --no-verify-jwt
supabase functions deploy start-exam --no-verify-jwt
supabase functions deploy submit-exam --no-verify-jwt
supabase functions deploy teacher-workspace --no-verify-jwt
```

For local schema work, add an ordered migration, keep `supabase/schema.sql` aligned, then replay and compare the local database. Applying SQL to a hosted project requires verifying the exact target and its migration history first; never assume the local baseline can safely be pushed to production.

## Frontend conventions

- Keep JavaScript framework-free and use small, readable DOM operations consistent with the existing pages.
- Share cross-grade quiz behavior in `assets/shared-quiz.js`; avoid duplicating quiz logic across grade HTML files.
- Put grade-specific values in `window.QUIZ_CONFIG`, including grade, score keys, and exam title.
- Preserve query parameters for term, grade, section, and Grade 9 subject. Valid terms are `1`, `2`, and `3`.
- Preserve the section model: grades 7-10 use named section slugs; grades 11-12 use their track slugs. Use the exact normalized slugs from `schema.sql`.
- Maintain relative asset paths and the existing `../` structure for grade pages.
- Bump the query-string cache-busting version on changed shared assets and CSS, for example `v=1.6.3`, and update every relevant HTML reference.
- Keep responsive behavior and the shared footer/theme/background UI consistent.
- Preserve support for older local-storage records as a fallback where the project already implements one.
- Do not add external dependencies or build tooling without a clear need; the project is intentionally static.

## Supabase conventions

- `assets/supabase-client.js` may contain only the Supabase project URL and publishable/anon key.
- Never place a `service_role` key, `STUDENT_PIN_PEPPER`, plaintext PIN, private token, or environment secret in browser code or GitHub.
- Student and Edge Function authorization must be enforced server-side. Browser-hidden controls are not an authorization boundary.
- Keep private rosters and answer keys outside browser-readable paths. Student browsers must not query `student_roster` directly.
- Use `invokeSupabaseFunction()` for Edge Function calls in browser code.
- Preserve anonymous sign-in, student PIN verification, and the `must_change_pin` flow.
- PIN checks use server-side salted PBKDF2-SHA256 credentials; do not implement or weaken PIN validation in frontend code.
- Official assessments and self-check assessments must remain separate in `assessment_mode`; self-check records must not contribute to official grades or rankings.
- Do not expose private exam data or answer indexes to the student quiz response. Server-side scoring is required.

## Exam data conventions

- Questions use stable string IDs and a `question` string plus an `options` array.
- Answer keys map each stable question ID to a zero-based option index.
- Questions and answer keys must remain paired for the exact grade, subject, section, and term.
- Term 2 and Term 3 must never silently fall back to Term 1 content.
- Storage partitions use paths such as `exam-content-private/grade7/salazar/term1/questions.json` and `answer-keys-private/grade7/salazar/term1/answer-key.json`.
- Grade 9 TLE is represented by the `tle` subject on Grade 9, not by an independent roster grade.
- Keep randomization, dependency grouping, and review/completion behavior centralized in `shared-quiz.js`.

## Edge Function conventions

- Edge Functions are Deno TypeScript files under `supabase/functions/<function>/index.ts`.
- Reuse helpers in `supabase/functions/_shared/` instead of duplicating auth, CORS, roster, PIN, and section logic.
- Return existing JSON error shapes and use status codes consistent with neighboring functions.
- Keep server-only secrets in Supabase secrets, never request parameters or source files.
- Add or update the Deno test suite when changing parsing or authorization behavior.
- Before deploying, confirm the corresponding schema migration has been applied.

## Privacy and GitHub Pages

- Never add private information or credentials to source control.
- Preserve the ignore rules in `.gitignore` for student photos, roster files, private JSON, result exports, temporary PIN exports, local credentials, and private tools.
- `.github/workflows/pages.yml` is an explicit allowlist. If adding a public HTML, JavaScript, CSS, or asset file that the site needs, update the workflow's `_site` copy commands.
- Do not publish `supabase/`, `tools/`, `scripts/`, `private-json/`, student photos, answer sources, roster sources, or SQL migrations through GitHub Pages.
- The public deployable Supabase key is expected to be publishable; the service-role key is forbidden.

## Validation

Use the smallest relevant validation:

1. For frontend changes, start `python -m http.server 8000` and check the affected page with HTTP and a browser.
2. For shared quiz changes, test term selection, sign-in/PIN behavior, both assessment modes, submission, review, and repeat-exam behavior.
3. For roster/parser changes, run the Deno roster test.
4. For question conversion changes, run the converter against a private fixture and inspect generated JSON IDs/indexes.
5. For Supabase changes, apply the schema and deploy functions to a test project before a production rollout.
6. For Pages changes, verify that only allowlisted public files are copied into `_site`.

Make surgical changes, preserve backward compatibility, and document direct operational changes in `README.md` or `supabase/README.md` when they affect setup or deployment.
