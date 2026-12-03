# Roles and permission boundaries

This document records the portal role boundaries established by [`database-schema.md`](./database-schema.md), [`../supabase/schema.sql`](../supabase/schema.sql), and the checked-in Edge Functions.

Database and Edge Function authorization are authoritative. Frontend visibility, disabled buttons, and hidden navigation are presentation only.

Before changing role-gated UI, RLS, or authorization logic, read this matrix and the database reference, then inspect the relevant SQL policy and Edge Function.

## Identity matrix

| Identity | Allowed scope | Forbidden scope |
|---|---|---|
| Public / anonymous visitor | Read active subjects, quiz settings, public leaderboard RPC results, and public pages | Direct roster/PIN/session/result access; private exam content; answer keys; admin actions |
| Student | Anonymous Auth session; PIN verification/change; own class exam; own sessions/results | Another student's identity or data; private rosters; answer keys; administrator or teacher operations |
| Teacher | Exact assigned grade/subject/section/term roster, results, uploads, history, and PIN reset requests | Unassigned grades/subjects/sections/terms; direct roster replacement; direct PIN reset; admin assignments |
| Administrator | Subjects, teacher assignments, complete roster import, PIN initialization, individual and section-wide PIN resets, reset requests, results, settings, and private exports | Actions outside server validation; service-role credentials in browser code |
| Supabase service role | Trusted server-side tables, credentials, roster, scoring, Storage, and Auth administration | Browser distribution; client-side configuration; public GitHub files |

## Role boundaries

### Public / anonymous

Public visitors may:

- Load public HTML/CSS/JavaScript.
- Read active rows from `exam_subjects`.
- Read the singleton `quiz_settings` row.
- Execute restricted `get_public_leaderboard` overloads.

They may not query private tables or receive private question/answer objects through browser SQL.

### Student

A student is represented by an anonymous Supabase Auth user temporarily bound to an active roster row.

The student must:

- Select a valid grade, section, and 8-digit PIN.
- Be active in `student_roster`.
- Have a matching server-side credential.
- Change a temporary PIN before starting a verified exam.
- Start within the verified grade and section.

Five failed attempts can lock that student/grade/section for 15 minutes.

RLS policies are defined to limit `exam_sessions` and `exam_results` to the owning student or authorized administrator. The checked-in schema does not explicitly grant browser-table privileges for these tables, so direct browser reads should not be assumed to work; Edge Functions and service-role workflows remain authoritative.

Official and self-check attempts are separate through `assessment_mode`.

### Teacher

A teacher must have a Supabase Auth account and one or more `teacher_assignments` rows.

An assignment grants access only to the exact:

- Grade
- Subject code
- Section
- Term

The teacher workspace may:

- View its assigned class roster.
- View assigned-class results.
- Export assigned-class results.
- View and export aggregate item-analysis reports for the exact assigned grade/subject/section/term, with Official and Self-Check analyzed separately.
- Upload an approved TOS blueprint for the exact assignment through the server-authorized workspace. The blueprint is private, tied to the exact exam content version, and used only to compare planned and mapped item distributions.
- Generate an assignment-scoped TOS template containing the current question IDs, without receiving question text or answer keys through that action.
- Record append-only item decisions or competency reteaching follow-up for complete logged reports. Decisions are tied to the exact content version and Official/Self-Check mode; all teachers assigned to that exact class/term and administrators may view them. Teachers cannot edit or delete decision records.
- Preview and upload questions and answer keys.
- View upload history.
- Roll back a prior upload only within assignment scope and when no blocking recent session exists.
- Request a PIN reset for an assigned student.

The teacher workspace may not:

- Replace the shared roster.
- Directly reset a PIN.
- Upload or view an exam outside assigned scope.
- Read learner-linked item-response rows or analyze another assignment.
- Read TOS objects directly from Storage or upload a TOS for an unassigned grade/subject/section/term.
- Read or record decisions for an unassigned grade/subject/section/term, or edit/delete a saved decision.
- View or modify other terms or sections.
- Use a hidden frontend control as an authorization mechanism.

Administrators and teachers both receive server-side assignment or admin checks in `teacher-workspace`. Teacher assignments do not grant administrator status.

### Administrator

An administrator is an exact `admin_users.user_id` match.

Administrators may:

- Manage active exam subjects.
- Manage teacher assignments and teacher Auth accounts.
- Import a complete roster preview and apply it transactionally.
- Initialize temporary PINs for active students without credentials.
- Reset credentials and revoke a student's verified Auth session.
- Reset every active student's PIN in one selected named grade/section after reviewing the count and confirming the roster preview. This includes active students who do not yet have credentials.
- Review and resolve or dismiss PIN reset requests.
- Read and delete exam results.
- Review teacher item-analysis decisions across assignments and delete entries for retention or correction. Administrators do not create or edit teacher decisions.
- Manage quiz timer settings.
- Manage private exam, answer-key, and export Storage objects.

Administrator status does not automatically grant a teacher assignment, and a teacher assignment does not imply administrator status.

### Supabase service role

The service role is used only by trusted Deno Edge Functions and SQL RPC calls. It may:

- Read private rosters and credentials.
- Hash and verify PINs.
- Create and validate student session bindings.
- Read private exam and answer-key objects.
- Calculate official and self-check scores.
- Import rosters and reset PINs.
- Manage private teacher upload history and Storage rollback.

The service-role key must never be included in browser JavaScript, HTML, static assets, SQL browser calls, or public repositories.

## Permission boundaries

### Authentication and authorization

- Anonymous sign-in provides an Auth user for student flows.
- `student-auth` verifies the active roster and PIN and binds the session.
- `is_verified = true` is required after the PIN is changed.
- `start-exam` and `self-check` re-check the verified session and active roster.
- `submit-exam` loads the session and private answer key server-side.
- `exam-admin` checks administrator membership before privileged actions.
- `teacher-workspace` checks administrator status or an exact assignment on every relevant action.

### PIN security

- PIN hashes use salted PBKDF2-SHA256.
- `STUDENT_PIN_PEPPER` is a server-only secret.
- Plaintext PINs are delivered only as temporary one-time exports from administrator workflows.
- Temporary PIN users must choose a new PIN and cannot use the student ID or current temporary PIN.
- PIN reset deletes the student's verified Auth binding and clears failed attempts.
- Section-wide PIN reset is one transaction: credentials, session revocation, lockout clearing, audit entries, and pending-request resolution all succeed or roll back together. The Edge Function checks administrator membership, requires a fresh roster preview, and returns plaintext temporary PINs only after the database transaction succeeds.
- PINs are not recoverable; lost PINs must be reset.

### Exam content

- Questions are private JSON.
- Answer keys are private JSON.
- The browser receives options but never receives the official answer key.
- Official scoring occurs in `submit-exam`.
- Self-check may receive correctness indexes for immediate feedback, but remains stored as `assessment_mode = 'self-check'`.
- Submitted item snapshots are written server-side to `exam_result_items`; the browser cannot read that table.

### Results and leaderboards

- Exam results include verified name, canonical student ID, grade, subject, section, term, mode, score, and total.
- Students may only read their own RLS-visible rows.
- Administrators may read/delete all result rows.
- Item-response snapshots are service-role-only. The admin dashboard receives aggregate item and competency metrics from `exam-admin` after its server-side admin check, never the underlying learner-linked response rows.
- Public leaderboards use security-definer RPCs restricted to valid grade/subject/section/term/mode inputs.
- Self-check results must not be used as official grades or rankings.
- Leaderboard RPCs should expose only name, score, total, and submission time.

## Section and subject separation

The data boundary is grade, subject, section, and term.

- Grade 9 VE and Grade 9 TLE use separate subject codes.
- Grade 9 TLE is subject `tle` within grade `9`, not a separate grade.
- Named section slugs are required for roster-backed Grades 11-12.
- `general` is legacy compatibility only for Grades 7-10.
- Teacher assignments are exact and must not imply neighboring sections or terms.
- TOS blueprints are accessed through the Edge Function only; a restrictive Storage policy denies direct access by browser roles for the TOS bucket.

## RLS summary

- `admin_users`: current-user read policy.
- `exam_subjects`: public/active read and administrator management/read-all.
- `teacher_assignments`: own-user read and administrator management.
- `exam_sessions`: own student read and administrator read.
- `exam_results`: own student read, public leaderboard only through RPC, and administrator read/delete.
- `exam_result_items`: direct browser access revoked; server-side service role only.
- `teacher_item_analysis_decisions`: direct browser access revoked; Edge Functions enforce exact teacher assignment access and administrator review/deletion.
- `quiz_settings`: public read and administrator management.
- Sensitive roster, credential, PIN, alias, reset, upload-history, and session internals: direct browser access revoked.

These policies are one layer. Edge Functions must independently validate every requested action.

## Core separation rules

- Public access never grants student or administrator access.
- Student verification never grants teacher or administrator access.
- A teacher assignment never grants administrator access.
- Administrator status never grants teacher assignment scope.
- One subject or section never grants access to another.
- One term never grants access to another.
- Self-check never grants official leaderboard status.
- Button visibility never grants a database or Storage capability.
- Service-role access never belongs in browser code.
