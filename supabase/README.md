# Supabase deployment

## Local Docker setup

The repository includes an ordered local migration at `supabase/migrations/` and disposable seed data at `supabase/seed.sql`.

Start the database, Auth, Storage, and Studio services. The optional Vector/Logflare log collector is excluded because its Docker-log source currently cannot reach the Docker API in this environment:

```powershell
supabase start --exclude edge-runtime,logflare,vector
```

In a separate terminal, serve the Edge Functions with the local-only pepper:

```powershell
supabase functions serve --no-verify-jwt --env-file supabase/.env.local
```

Start the static frontend in another terminal:

```powershell
python -m http.server 8000
```

Open `http://localhost:8000` for the frontend and `http://127.0.0.1:54323` for Supabase Studio. The browser client automatically uses `http://127.0.0.1:54321` on localhost. `supabase/.env.local` is ignored by Git and must contain only disposable local secrets.

Reset the local database and rerun migrations/seed data:

```powershell
supabase db reset
```

Stop the Docker stack:

```powershell
supabase stop
```

The seed creates local roster rows for grades 7-12. It does not create Supabase Auth accounts or PIN credentials. Create disposable admin/teacher accounts in Studio or through the local Auth API, then add exact `admin_users` or `teacher_assignments` rows. Initialize student PINs through the local `exam-admin` function.

The initial migration is a local replay baseline copied from the consolidated `schema.sql`; it is not evidence that the same migration is deployed remotely or recorded in a hosted migration ledger. Do not push this baseline to a hosted project without first verifying its schema and migration history.

The GitHub Pages site must contain only the publishable Supabase key. Never put a `service_role` key in this repository.

## Required setup

1. In the Supabase Dashboard, open **Authentication > Sign In / Providers** and enable **Anonymous Sign-Ins**. Anonymous Auth provides the browser session; `student-auth` verifies the student's ID and PIN before either exam function can start a session.
2. Configure Google OAuth for the administrator account.
3. Apply `schema.sql` in the Supabase SQL Editor.
4. Create the private exam, answer-key, and export buckets listed in `schema.sql` (the legacy student-data bucket is not needed).
5. Upload section-specific question JSON files to `exam-content-private/gradeX/section/termN/questions.json`.
6. Upload matching answer-key JSON files to `answer-keys-private/gradeX/section/termN/answer-key.json`.
7. Set the server-only `STUDENT_PIN_PEPPER` Supabase secret and deploy the Edge Functions in `functions/` with the service-role secret configured by Supabase.
8. Add the administrator's Auth user ID to `admin_users`.
9. Publish the updated admin dashboard, then import the approved full-roster CSV in **Admin Dashboard > Students > Student Roster**.
10. Add each teacher's Auth user ID and only the grade/subject tracks and terms they handle to `teacher_assignments`.

## Trimester structure and rollout

Keep each grade/subject track and section as the storage partition, with term-specific question and answer-key files beneath it. Student identity and class membership live in the private `student_roster` database table; they are no longer served from roster files:

```text
student_roster (grade_level, section)
exam-content-private/gradeX/section/termN/questions.json
answer-keys-private/gradeX/section/termN/answer-key.json
```

Use `X` = `7`, `8`, `9`, `10`, `11`, or `12`; `subject` is the subject code for that grade, and `section` is the lowercase section slug (`salazar`, `balunto`, `cuachon`, `diama`, `aguas`, `laogan`, `capili`, `academics`, `techpro`, `humss`, `fcs`, or `css`); and `N` = `1`, `2`, or `3`. Grade 9 TLE is modeled as a subject inside Grade 9, not as a separate grade track, and each grade/subject/section remains isolated by assignment and storage path.

Sectionless exam files from the previous release map to the `general` legacy section (`gradeX/termN/...`). The student directory accepts only named grade/section combinations.

Roll out in this order:

1. Back up the existing database and private Storage objects. Keep existing root-level Term 1 exam files until canonical `term1/` objects have been checked.
2. Apply `schema.sql`. It creates the private student directory and import audit table; it does not delete legacy credentials or results.
3. Deploy `student-auth`, `exam-admin`, `self-check`, `start-exam`, `teacher-workspace`, and `submit-exam`.
4. Publish the updated admin dashboard so the CSV import controls are available.
5. In **Admin Dashboard > Students > Student Roster**, choose the complete CSV, validate and review its preview, then explicitly import it. Missing IDs are marked inactive—not deleted. The operation updates roster profiles atomically and does not change PIN credentials or exam results.
6. Use **Student PIN access** to initialize temporary PINs for active students who do not yet have credentials. If a section-wide reset is needed, review the active student count and confirm **Reset All PINs in Section**; this resets every active student in that named section, including students who did not previously have credentials. Deliver downloaded PINs privately.
7. Upload and verify a question file and matching answer key for every grade/subject/section/term intended for release. Smoke-test student sign-in, PIN changes, teacher roster views, both assessment modes, results, and leaderboards.
8. Keep old roster JSON objects as private backups during verification. Updated application code does not read them. Remove them only after the database-backed roster is confirmed in production.

Do not release a term until both private files exist and pass a test submission. The current VE converter covers Grades 7, 8, 9, and 10; Grade 9 TLE needs a term-aware conversion/source workflow before its later-term content can be prepared. Terms 2 and 3 also require their approved exam and answer-key source files; the portal must not reuse Term 1 content for either term.

### Item analysis rollout

For an existing hosted project, first verify its exact target and migration history, and back up the database. Confirm that `supabase/migrations/20261202143500_item_analysis.sql` is already recorded; apply it only if it is genuinely pending and the hosted schema has been reviewed. Do not apply a local baseline blindly to production.

New submissions store private, version-bound item snapshots. Existing result rows remain valid and can contribute to exam-level MPS, but cannot supply historical item difficulty, discrimination, or competency results. The admin report shows item-log coverage and excludes missing/incomplete item logs from item metrics.

The teacher workspace provides the same aggregate metrics only for the selected exact teacher assignment (grade, subject, section, and term). Teachers select Official or Self-Check separately; they cannot read learner-linked item-response rows. This uses the existing item-response schema, so enabling it requires deploying `teacher-workspace` and publishing the teacher workspace page, not another database migration.

The report uses configurable per-report starting values (30–80% item difficulty, D minimum 0.20, competency MPS threshold 75%, upper/lower groups targeting 27%, minimum group size 5). These are editable local screening settings, not DepEd-mandated thresholds. Difficulty is correct responses divided by logged responses; higher values mean easier items. Discrimination is the upper-group proportion correct minus the lower-group proportion correct. MPS is the mean of submitted attempt percentage scores. Boundary ties are included; discrimination is unavailable if tied groups overlap or either group is below the minimum. Each submitted attempt counts separately. Competency summaries require consistently tagged question objects; untagged items remain available for item-level analysis. Negative discrimination prompts review of the answer key, ambiguity, and competency alignment before an item is revised. Reports and exports include the reason behind each item action and the available response counts. CSV/Excel exports contain filtered aggregates and item metadata, not learner-linked answer rows.

### Teacher-uploaded TOS blueprints

Teachers may generate an assignment-scoped JSON template containing the current question IDs, then upload a completed TOS blueprint only for their exact assigned grade, subject, section, and term. The template action returns no question text or answer keys. The Edge Function validates the uploaded blueprint against the current private exam question IDs and answer key, then stores it in the non-public `tos-private` bucket under the SHA-256 exam content version. A restrictive Storage RLS policy denies browser-role access to this bucket. A replacement exam version requires a matching new TOS; prior blueprints remain available for matching historical content versions.

The blueprint identifies its approved source, defines source-provided cognitive-level labels, records each competency's planned item count and allocation by level, and maps each current question ID exactly once to a competency and level. The report compares planned counts/weights with mapped items and adds MPS evidence. No cognitive taxonomy or curriculum code is invented by the portal. Least-learned competency flags require at least 2 mapped items and 10 logged responses; these are local screening minimums, not DepEd standards. CSV/Excel exports include TOS alignment and item mappings without learner identifiers.

### Teacher item-analysis follow-through history

Teachers assigned to the exact class/term can append a decision to a complete logged item-analysis report: retain, revise, investigate the answer key, or reteach a competency. Each entry is separated by assignment, Official/Self-Check mode, exact exam content version, item or competency target, author, and timestamp. Notes are optional and limited to 1,000 characters; do not include student names or IDs.

Entries are append-only for teachers. Other teachers assigned to that exact class/term and administrators can view them; admins can remove entries for retention or correction. There is no automatic expiration. The teacher report links decisions to the first later exam version after the decision and, when stable IDs remain, shows whether an item changed and its later difficulty/discrimination or the competency's later MPS. CSV/Excel exports include the decision history. Learner-linked item responses and answer keys are never included in the decision records.

Supabase database backups do not include Storage object contents. These migrations add database and bucket-policy metadata without replacing exam or answer-key objects; if a full object-level restore point is required, back up private Storage files separately to an encrypted, access-restricted location outside this repository.

For the TOS and decision-history enhancements, apply `supabase/migrations/20261203083000_teacher_tos_analysis.sql` first, then `supabase/migrations/20261203090000_teacher_item_analysis_decisions.sql`. Only after both migrations are applied, deploy the updated `submit-exam`, `teacher-workspace`, and `exam-admin` functions, then publish the updated dashboard and teacher workspace pages through the GitHub Pages workflow. The migrations are additive; verify the exact hosted project and migration history and obtain production approval before applying either migration.

## Student roster CSV

Use the admin dashboard to import the complete current roster as UTF-8 CSV. Required columns are `student_id_number`, `full_name`, `grade_level`, and `section`. Optional columns are `sex` and `active`; omitted `active` defaults to `true`. `section` may be a lowercase/case-insensitive section slug such as `salazar`, or a grade-prefixed value such as `7-Salazar`; the importer stores the normalized slug. Every ID must be unique in the file. The upload is limited to 1.5 MB and 5,000 rows.

Preview validates the entire file before import and reports how many records will be added, updated, or marked inactive. Import is one database transaction: malformed input is rejected without a partial update. Students omitted from the complete source file are marked inactive; rows are never deleted. Existing PIN credentials and historical exam results are not changed or remapped. Keep the source CSV private and do not place it in the repository or public site.

The roster table and import audit are not readable by browser roles. Admin and teacher pages access roster data only through authenticated Edge Functions; student and exam flows use the service-role-backed roster lookup. The import audit records the administrator and aggregate row counts, not a copy of the uploaded CSV.

## Teacher uploads

Create teacher accounts in Supabase Auth, then assign only the grade, section, and terms they handle. Section names are `7: salazar, balunto`; `8: cuachon, diama`; `9 VE and TLE subjects: aguas, laogan`; `10: capili`; `11: academics, techpro`; and `12: humss, fcs, css`. To grant one teacher all three terms for Grade 7 Salazar only, run:

```sql
insert into public.teacher_assignments (user_id, grade, section, term)
select users.id, '7', 'salazar', terms.term::smallint
from auth.users as users
cross join generate_series(1, 3) as terms(term)
where lower(users.email) = lower('teacher@example.com')
on conflict do nothing;
```

Replace `teacher@example.com`, `7`, and `salazar` with the Auth email, grade/subject track, and one of that grade's section slugs. Run the statement separately for each additional section the teacher handles. Each insert grants Terms 1, 2, and 3 for that exact class only. The workspace accepts a validated `questions.json` and matching `answer-key.json`; roster files are no longer accepted or required. Combined exam file size is limited to 1.4 MB. Uploads remain in private Storage. Replacing an exam is blocked if that grade/section/term has a recent unsubmitted session; schedule uploads outside exam windows. Assignments and uploads are authorized again by the Edge Function; hiding controls in the browser is not the access boundary.

More than one teacher can be assigned to the same grade, subject, section, and term. In the admin dashboard, enter multiple teacher Auth emails separated by commas to assign them together.

Deploy the upload function with the other Edge Functions:

```powershell
supabase functions deploy teacher-workspace --no-verify-jwt
```

The teacher workspace provides assignment readiness, assigned-class results and Excel export, read-only shared rosters, JSON preflight/templates, and exam upload history with rollback. Results, roster rows, history, PIN-reset requests, and rollback are checked server-side against the signed-in teacher's exact grade, subject, section, and term assignment. Teachers cannot replace the shared section roster or directly reset student PINs. Upload history stores previous question/answer-key objects under private `_history/` paths; rollback is blocked during recent unsubmitted attempts and also creates a history entry. Apply the updated `schema.sql` before deploying `teacher-workspace`.

Teachers can request a student's PIN reset from that student's roster row. An admin reviews requests in **Admin Dashboard > Students > Student PIN access**, then resets or dismisses the request. The temporary PIN is delivered as a one-time download; provide it privately.

## Admin password recovery

In **Authentication > URL Configuration**, set the **Site URL** to `https://ulhs.github.io/exam` and add `https://ulhs.github.io/exam/admin/index.html` to the allowed **Redirect URLs**. The admin login page requests reset links with this callback URL. After changing these settings, request a new reset link from the admin login page; previously sent links may still point to the old URL.

When upgrading an existing deployment, run the current `schema.sql` before deploying functions or publishing the updated pages. It adds term metadata to sessions and results, assigning existing rows to Term 1, along with verified `student_name` and `assessment_mode` fields, canonical `student_id_number` fields, the private `student_roster` table and atomic import function, shared quiz timer settings, admin result deletion permissions, and the restricted term-scoped `get_public_leaderboard` RPC. Existing `student_id` database columns remain synchronized during the compatibility rollout. New exam rows capture the name from the database-backed active roster. Term 1 functions first read the new `term1/` exam path and fall back to the previous grade-level path so current exams continue to work during migration. Requests from older cached clients that omit a term and calls to the older leaderboard RPC are restricted to Term 1. Terms 2 and 3 require their own uploaded exam files and never fall back to Term 1. Roster data is imported and administered through the authenticated `exam-admin` Edge Function; student browsers never query the roster table directly.

## Student ID and PIN Login

Students enter their active database roster `student_id_number` and an 8-digit PIN. The browser creates an anonymous Supabase session, then `student-auth` verifies the PIN server-side and binds that session to the student's grade and section. During the compatibility rollout, functions still accept the legacy `studentId` request field name. `start-exam` and `self-check` reject unverified sessions and students not currently active in the database roster. A first-use or reset PIN must be changed before an exam can start. PIN hashes use salted PBKDF2-SHA256 and the server-only `STUDENT_PIN_PEPPER`; never put the pepper or a plaintext PIN in the frontend, CSV, or repository. Keep the pepper stable and backed up securely because rotating it makes existing PIN hashes unusable.

Apply `schema.sql` (or the required migration), set `STUDENT_PIN_PEPPER` as a Supabase Function secret, deploy the updated `exam-admin` function, import the full roster CSV, then use **Admin Dashboard > Students > Student PIN access** to initialize each section. Initialization creates PINs only for active roster entries without credentials; it does not reset existing PINs. An individual reset replaces one student's credential. **Reset All PINs in Section** first previews the active roster count and requires confirmation; the server rejects a stale roster preview. It resets all active students in the selected named grade/section, including students without previous credentials. Credential updates, session revocation, lockout clearing, per-student audit entries, and pending reset-request resolution are atomic. A database error rolls back the full reset. If the function request fails after the database may have committed, check the `exam-admin` logs and current credential/audit state before distributing PINs; reset the section again to issue a fresh matching CSV if the outcome is uncertain. The downloaded CSV contains temporary PINs and must be delivered privately. Admin resets require the student to change the temporary PIN before starting an exam. PINs are not retrievable later; reset a lost PIN. Five failed attempts lock that student and section for 15 minutes.

The section-wide reset and coordinated PIN-initialization RPCs require `supabase/migrations/20261201000805_reset_section_student_pins.sql` before deploying the updated `exam-admin` function. For a hosted project, verify the target and migration history before applying it; do not assume the local baseline can be pushed safely.

If section PIN initialization returns `Administrator request could not be completed`, no temporary PIN file was returned. Check **Edge Functions > exam-admin > Logs** for the underlying error; confirm the `STUDENT_PIN_PEPPER` secret is configured with at least 32 characters and that the current `schema.sql` has been applied. After correcting the cause, retry initialization; it creates PINs only for active students who still lack credentials. Do not reset existing credentials just to troubleshoot initialization.

For a fresh roster cutover, this initialization creates accounts for the new IDs while retaining existing credentials and exam results under their old IDs. It does not transfer old PINs or re-key historical results; treat those as separate legacy records unless a verified mapping is prepared later.

## Self-Check Mode

The `self-check` Edge Function is for learning feedback, not official grading. It verifies the student, creates a session, and returns question correctness indexes so the browser can show immediate feedback. The completed attempt is still scored and recorded with `assessment_mode = 'self-check'`, but it must be excluded from official grades and rankings. Students must use `Official Assessment` for graded exams.

Deploy it with:

```powershell
supabase functions deploy self-check --no-verify-jwt
supabase functions deploy start-exam --no-verify-jwt
supabase functions deploy submit-exam --no-verify-jwt
```

The expected object layout is:

```text
exam-content-private/grade7/term1/questions.json
answer-keys-private/grade7/term1/answer-key.json
```

For a named section, add its slug between the grade and term, for example `exam-content-private/grade7/salazar/term1/questions.json`. Student data is managed in `public.student_roster`, not in Storage.

Convert VE source exam files into a term-specific private working directory with `node tools/convert-exams.mjs 1` (replace `1` with `2` or `3` for later terms). It expects files named `g7-ve-termN-questions.json`, `g8-ve-termN-questions.json`, `g9-ve-termN-questions.json`, and `g10-ve-termN-questions.json` in the user's Downloads folder; the existing Grade 9 versioned JSON source is used for Term 1 when present. The Grade 9 question-bank converter accepts the term and an optional source path: `node tools/convert-grade9-bank.mjs 1 "grade9/grade9-question bank.txt"`. Upload the generated JSON to the matching private buckets; do not publish `private-json`.

Question objects must have stable IDs and options. Add an optional `competency` field to enable competency-level MPS and least-learned flags:

```json
[
  {
    "id": "grade7-q1",
    "question": "...",
    "options": ["...", "...", "...", "..."],
    "competency": "Optional learning competency or topic"
  }
]
```

Use the same competency label for items assessing the same learning competency. Items without a competency label still appear in item-level analysis.

Teacher-workspace TOS uploads use a separate JSON blueprint, not extra question fields. Cognitive-level names and competency codes come from the approved TOS source:

```json
{
  "schemaVersion": 1,
  "sourceTitle": "Approved school TOS title",
  "sourceReference": "Optional filename or reference",
  "cognitiveLevels": [
    { "id": "level-a", "label": "Source-provided level A" },
    { "id": "level-b", "label": "Source-provided level B" }
  ],
  "competencies": [
    {
      "id": "competency-a",
      "code": "Optional source code",
      "title": "Source competency title",
      "plannedItemCount": 2,
      "targetItemCounts": { "level-a": 1, "level-b": 1 }
    }
  ],
  "itemMappings": [
    {
      "questionId": "exact-current-question-id",
      "competencyId": "competency-a",
      "cognitiveLevelId": "level-a"
    }
  ]
}
```

Every competency must define a non-negative target count for every cognitive level, and those counts must sum to its planned item count. Map each current exam question ID once. Uploading a changed exam creates a new content version; upload a matching TOS for that version before comparing planned and actual distributions.

Answer-key objects must map question IDs to zero-based option indexes:

```json
{
  "grade7-q1": 1
}
```

Roster objects must contain the exact display name and a stable student ID:

```json
[
  { "student_id_number": "g7-001", "studentId": "g7-001", "displayName": "Student Name", "active": true }
]
```

Do not upload the current `students-list.js` or `answer-key.js` files to a public repository. They contain personal data and answer keys.
