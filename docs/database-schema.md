# Database schema and access-control reference

This document is the repository index for the assessment portal's PostgreSQL schema and authorization model. The exact SQL definitions are in [`../supabase/schema.sql`](../supabase/schema.sql), and implementation details are in [`../supabase/functions/`](../supabase/functions/).

Before changing database objects or role-gated UI, read this document and [`role-matrix.md`](./role-matrix.md). SQL is authoritative for column types and constraints; Edge Function source is authoritative for server-side workflows. This index must not replace either source.

## Change and deployment workflow

1. Add an ordered migration under `supabase/migrations/` for every schema or RLS change, and keep `supabase/schema.sql` aligned as the consolidated schema reference.
2. Update this document and `role-matrix.md` in the same approved change.
3. Update any affected Edge Function and browser role-gated UI.
4. Validate local schema changes with `supabase db reset` and `supabase db diff --local --schema public`; test RLS and Edge Function behavior locally where practical.
5. Apply SQL to a remote project only after reviewing the target and its migration history; do not execute unapproved production SQL or assume local migrations are safe to push remotely.
6. Deploy only the corresponding Edge Functions after their schema dependencies are available.
7. Do not publish private data or service-role credentials through GitHub Pages or the repository.

The repository now includes `supabase/config.toml`, a Docker-backed local Supabase setup, a disposable `supabase/seed.sql`, and an initial migration at `supabase/migrations/20261130095634_initial_assessment_schema.sql`. The initial migration was copied from the consolidated `supabase/schema.sql` to establish a local replay baseline; it does not prove that the migration has been applied to any hosted project or reconciled with its migration ledger. Keep hosted database state and migration history unverified until the intended project is inspected.

The local Supabase `Vector`/Logflare log collector may restart if its Docker-log source cannot connect to the Docker API. This does not prevent local database, Auth, REST, Storage, or Edge Function testing. The documented lightweight local startup excludes the optional log collector; omit those exclusions only when Docker API-backed log collection is available and needed.

## Exam partition model

Grades are strings constrained to `7`, `8`, `9`, `10`, `11`, and `12`.

Valid section slugs are:

| Grade | Valid sections |
|---|---|
| 7 | `general`, `salazar`, `balunto` |
| 8 | `general`, `cuachon`, `diama` |
| 9 | `general`, `aguas`, `laogan` |
| 10 | `general`, `capili` |
| 11 | `academics`, `techpro` |
| 12 | `humss`, `fcs`, `css` |

The public student roster rejects `general`. It is only a legacy, unsectioned compatibility value for Grades 7-10.

Subjects are keyed by `(grade, subject_code)`. The seed subjects are Values Education for Grades 7-10 and TLE for Grade 9. Grade 11 and 12 have legacy inactive `ve` rows.

Terms are integers `1`, `2`, or `3`. Term 2 and Term 3 content must not fall back to Term 1.

## Core table catalog

### `public.admin_users`

| Column | Constraint |
|---|---|
| `user_id` | UUID primary key; foreign key to `auth.users(id)` with cascade delete |
| `role` | Text, default `admin`, constrained to `admin` |
| `created_at` | Timestamp, default now |

Membership identifies an administrator. The table is RLS-protected and direct admin lookup is limited to the current user; administrator management is primarily enforced in Edge Functions using the service-role client.

### `public.student_roster`

Canonical active student directory.

| Column | Constraint |
|---|---|
| `student_id_number` | Text primary key |
| `full_name` | Non-empty text |
| `sex` | Nullable text |
| `grade_level` | One of Grades 7-12 |
| `section` | Valid named section for the grade; `general` is prohibited |
| `active` | Boolean, default true |
| `updated_at` | Timestamp, default now |

Direct browser access is revoked from `anon` and `authenticated`. Access is through authenticated administrator/teacher Edge Functions or trusted service-role flows.

### `public.student_roster_imports`

Audit aggregate for roster imports.

| Column | Constraint |
|---|---|
| `id` | Identity primary key |
| `imported_by` | UUID foreign key to `auth.users(id)` |
| `imported_at` | Timestamp |
| `source_rows` | Positive integer |
| `inserted_rows`, `updated_rows`, `deactivated_rows` | Non-negative integers |

The import transaction rejects malformed arrays, duplicates, invalid grade/section pairs, and more than 5,000 rows. Missing source IDs are marked inactive rather than deleted. Imported source contents are not stored in this audit table.

### `public.student_credentials`

Server-only PIN credentials.

| Column | Constraint |
|---|---|
| `student_id` | Legacy text primary key |
| `student_id_number` | Non-null canonical student ID, synchronized with `student_id` |
| `grade`, `section` | Valid exam partition |
| `pin_hash` | PBKDF2-SHA256 string |
| `must_change_pin` | Boolean, default true |
| `updated_at` | Timestamp |

Direct browser access is revoked. The canonical and legacy identifiers must match; triggers synchronize them and reject conflicting updates.

### `public.student_auth_sessions`

Links an Auth user to one verified student session.

| Column | Constraint |
|---|---|
| `user_id` | UUID primary key and Auth user foreign key |
| `student_id` | Legacy credential foreign key |
| `student_id_number` | Canonical credential foreign key |
| `grade`, `section` | Valid exam partition |
| `is_verified` | False until a temporary PIN is changed |
| `updated_at` | Timestamp |

Both PIN and session identity are required for exam starts. Direct browser access is revoked.

### `public.student_pin_attempts`

Five failed PIN attempts lock the ID for 15 minutes within one grade/section partition.

Fields include `student_id`, `student_id_number`, `grade`, `section`, `failed_attempts`, `window_started_at`, and `locked_until`. Direct browser access is revoked.

### `public.student_pin_audit`

Records `initialize` and `reset` PIN actions with the administrator Auth ID. Direct browser access is revoked.

### `public.student_pin_reset_requests`

Teacher-created PIN reset requests.

| Column | Constraint |
|---|---|
| `id` | UUID primary key |
| `student_id` / `student_id_number` | Legacy/canonical synchronized IDs |
| `grade`, `section` | Valid exam partition |
| `requested_by` | Requesting Auth user |
| `status` | `pending`, `resolved`, or `dismissed` |
| `requested_at`, `resolved_at` | Timestamps |
| `resolved_by` | Resolving Auth user |

Only one pending request is allowed per student/grade/section.

### `public.student_id_aliases`

Maps a legacy student ID to a canonical `student_id_number` for migration compatibility. Direct browser access is revoked.

### `public.exam_subjects`

| Column | Constraint |
|---|---|
| `grade`, `subject_code` | Composite primary key |
| `subject_name` | Non-empty text |
| `is_active` | Boolean |
| `sort_order` | Integer |

Public and authenticated users may read active subjects. Administrators may manage and read all subjects.

### `public.teacher_assignments`

Exact term-scoped teacher permissions.

| Column | Constraint |
|---|---|
| `user_id` | Auth user |
| `grade` | Grade 7-12 |
| `subject_code` | Foreign key to `exam_subjects` |
| `section` | Valid section for the grade |
| `term` | 1, 2, or 3 |

The composite primary key is `(user_id, grade, subject_code, section, term)`. Teachers may read their own assignments; administrators may manage all assignments.

### `public.teacher_upload_history`

Records exam uploads and rollbacks.

Fields include uploader identity/email, grade, subject, section, term, action (`upload` or `rollback`), previous private Storage paths, and creation time. Direct browser access is revoked.

### `public.exam_sessions`

One exam session per started attempt.

Key fields:

- Auth `user_id`
- Grade, subject, section, and term
- Canonical and legacy student IDs
- Student name snapshot
- `assessment_mode`: `official` or `self-check`
- Start/submission timestamps

Each result references one session and user pair. Sessions are not mutable by ordinary browser SQL; Edge Functions create and update them with the service role.

### `public.exam_results`

Verified scored result.

Key fields:

- Session and user foreign key
- Grade, subject, section, term
- Canonical and legacy student IDs
- Student name snapshot
- Assessment mode
- `score` and positive `total`
- Submission timestamp

Students may read their own rows. Administrators may read and delete all rows. Public leaderboard access is provided only through `get_public_leaderboard` RPCs, not direct public table reads.

### `public.exam_result_items`

Server-only item snapshot for a scored result. One row is stored for every question, including unanswered questions.

Key fields:

- `result_id`, `question_id`, and SHA-256 `content_version`
- Question text, optional competency/topic, and option text snapshot
- Server-validated correct and selected option indexes
- `is_correct`, with unanswered items recorded as incorrect

The table has RLS enabled and all direct `anon`/`authenticated` privileges revoked. Only service-role Edge Function and RPC workflows can write or read these rows. The admin report returns aggregates, not learner-linked response rows. Deleting a result cascades to its item snapshots.

### `public.teacher_item_analysis_decisions`

Append-only teacher follow-through records tied to an exact assignment, assessment mode, content version, and item or competency.

Key fields:

- Assignment scope: `grade`, `subject_code`, `section`, and `term`
- `assessment_mode` and SHA-256 `content_version`
- `target_type`, `target_id`, and a label snapshot
- Decision (`retain`, `revise`, `investigate_key`, or `reteach_competency`), optional note, author UUID, and timestamp

The author UUID intentionally has no foreign key so attribution remains in the history if an Auth account is removed. RLS is enabled and all direct browser-role privileges are revoked. Edge Functions enforce exact assignment access for teacher reads/writes; admins can read and remove records for retention or correction. Teachers cannot edit or delete entries. Notes must not contain student identifiers. Reports compare later versions by stable item or competency identifiers when data is available.

### `public.quiz_settings`

Singleton row with `id = 1`.

Fields include `timer_enabled`, `duration_minutes`, `warning_minutes`, and `updated_at`. The public can read settings; only administrators can update them.

## Foreign keys and synchronization

- Credential, session, and result tables retain compatibility `student_id` values synchronized with `student_id_number`.
- Insert/update triggers reject conflicting legacy/canonical IDs.
- `exam_results.session_id` is unique and references `(exam_sessions.id, exam_sessions.user_id)`.
- `exam_result_items.result_id` references `exam_results(id)` with cascade delete; its composite primary key prevents duplicate question rows for a result.
- Decision records retain their assignment, version, mode, and author snapshot without depending on result-row or Auth-user foreign keys.
- Subject assignments and exam partitions reference `exam_subjects(grade, subject_code)`.
- Teacher assignments, sessions, results, and upload history are scoped by grade/subject/section/term. Item rows retain the exact question snapshot and content version used at submission.

Do not create new direct foreign keys or rename identifier columns without updating these compatibility guarantees.

## Security-definer database functions

### `import_student_roster`

Service-role-only transactional roster import. It validates the complete JSON array, imports/updates rows, deactivates omitted active rows, and records aggregate import counts.

### `reset_student_pin`

Service-role-only single-student PIN reset. It validates an optional pending reset request, sets a temporary credential, revokes Auth-bound student sessions, clears failed attempts, records audit history, and resolves the request in one transaction. It shares the roster-import advisory lock with roster imports and section-wide PIN resets.

### `initialize_section_student_pins`

Service-role-only insertion of missing temporary credentials for a supplied subset of active students in one named grade/section. It leaves existing credentials unchanged, serializes with roster imports and PIN resets, and atomically writes audit rows only for credentials it actually creates. The caller returns temporary PINs only for IDs returned by this function.

### `reset_section_student_pins`

Service-role-only, all-or-nothing reset for every active student in one named grade/section. It validates the submitted IDs and PBKDF2 hashes against the current active roster while holding the roster-import advisory lock, then upserts temporary credentials, revokes Auth-bound sessions, clears failed attempts, records one audit row per student, and resolves pending reset requests for those students. Any validation or database error rolls back the full reset. The caller must first preview the roster and reconfirm if it changes; plaintext temporary PINs are generated and returned only by the authenticated `exam-admin` Edge Function after the transaction succeeds.

### `get_public_leaderboard`

Publicly executable overloads provide restricted term/section leaderboard reads. The primary overload takes grade, subject, section, term, and assessment mode. Compatibility overloads support legacy grade and term callers.

The leaderboard returns the best attempt per student, ordered by score and submission time, with a limit of 10. It exposes only student name, score, total, and submission time.

### `record_exam_result_with_items`

Service-role-only transaction that locks an unsubmitted session, validates the submitted score against the complete item-response array, inserts the scored result and every item snapshot, and marks the session submitted. A failure rolls back the result, item rows, and session update together.

### `is_valid_exam_section`

Immutable SQL function that validates grade/section combinations.

## RLS and role boundaries

RLS is enabled for the portal tables.

- Anonymous and authenticated users can read active exam subjects and singleton quiz settings.
- Anonymous users cannot directly read rosters, credentials, sessions, results, or private PIN tables.
- RLS policies restrict students to their own session/result rows and administrators to all rows.
- `exam_result_items` has no browser-role grants or read policies; administrators receive scoped aggregate reports through the admin-authorized `exam-admin` Edge Function, and teachers receive them only for an exact assigned grade/subject/section/term through `teacher-workspace`.
- `teacher_item_analysis_decisions` has no browser-role grants or read policies. Teachers read and append records only within an exact assignment; administrators can review and delete records through `exam-admin`.
- Administrators read all sessions/results and manage subjects, quiz settings, and assignments.
- Teacher assignments can be read by their own user.
- Sensitive tables have direct grants revoked from browser roles and granted to `service_role`.

No explicit browser-table `SELECT`, `INSERT`, `UPDATE`, or `DELETE` grants are defined for `exam_sessions` or `exam_results` in the checked-in schema. RLS policy definitions do not grant missing table privileges. Any future direct browser access to these tables requires an explicit privilege review and grant, while retaining the narrow RLS policies.

The Edge Functions are the authoritative workflow boundary for login, PIN changes, roster imports, teacher assignments, uploads, exam start, scoring, and PIN resets.

## Storage

Private buckets:

| Bucket | Purpose |
|---|---|
| `exam-content-private` | Question JSON |
| `answer-keys-private` | Answer-key JSON |
| `exports-private` | Private result/export objects |
| `tos-private` | Teacher-uploaded TOS blueprints keyed to an exact exam content version |

Storage RLS applies a restrictive deny policy to `anon` and `authenticated` for `tos-private`, so broad policies for other buckets cannot accidentally grant access. Teachers upload through the authenticated `teacher-workspace` Edge Function, which enforces the exact assignment and stores the blueprint with the service role. Students and public pages cannot read the bucket.

Canonical question/answer paths use:

- `exam-content-private/grade<grade>/<subject>/<section>/term<term>/questions.json`
- `answer-keys-private/grade<grade>/<subject>/<section>/term<term>/answer-key.json`

TOS blueprints are stored under the matching assignment and SHA-256 exam content version:

- `tos-private/grade<grade>/<subject>/<section>/term<term>/<content-version>/tos.json`

For a sectionless legacy Grade 7-10 exam, omit the section:

- `grade<grade>/<subject>/term<term>/...`

Legacy exam path fallbacks may exist for Term 1 during migration. Terms 2 and 3 must use only their uploaded canonical content.

Teacher upload history stores prior private objects under `_history/` paths. Storage policies restrict direct object management to administrators; teachers operate through the authorized `teacher-workspace` function.

## Edge Function boundaries

- `student-auth`: anonymous Auth session, roster/PIN verification, PIN changes, lockout, and session binding.
- `start-exam`: verifies the student and active roster, loads questions, and creates an official session.
- `self-check`: verifies the student and loads questions/answer indexes for practice; stores the attempt as `self-check`.
- `submit-exam`: validates the session and answers, loads private content, calculates the score server-side, fingerprints the exact exam version, and calls the atomic result/item RPC.
- `exam-admin`: administrators manage subjects, assignments, rosters, PINs, reset requests, and reports, including item analysis aggregated server-side by term, grade, subject, section, mode, and content version.
- `teacher-workspace`: exact-assignment roster views, results, aggregate item analysis, uploads, history, rollbacks, and TOS blueprint uploads. TOS uploads are validated against the current question IDs, stored privately against the current content version, and returned only as aggregate/item-mapped reports for the authorized assignment. Item-analysis responses omit learner-linked rows and keep Official and Self-Check modes separate.

The browser never calculates official grades from private answer keys.

Item difficulty, upper/lower discrimination, and competency MPS thresholds are editable per-report parameters rather than DepEd-mandated constants. The dashboard starts with configurable defaults; exports include the selected method and thresholds. The upper/lower method targets the top/bottom 27%, includes tied boundary scores, and suppresses discrimination if the groups overlap or either group is below the configured minimum. Each submitted attempt counts separately. Historical results without item snapshots can contribute to exam-level MPS but are excluded from item and competency metrics.
