# Supabase deployment

The GitHub Pages site must contain only the publishable Supabase key. Never put a `service_role` key in this repository.

## Required setup

1. Enable Anonymous Sign-Ins in Supabase Auth for student sessions.
2. Configure Google OAuth for the administrator account.
3. Apply `schema.sql` in the Supabase SQL Editor.
4. Create the private buckets listed in `schema.sql`.
5. Upload sanitized question JSON files to `exam-content-private`.
6. Upload answer-key JSON files to `answer-keys-private`.
7. Upload roster JSON files to `student-data-private`.
8. Deploy the Edge Functions in `functions/` with the service-role secret configured by Supabase.
9. Add the administrator's Auth user ID to `admin_users`.

When upgrading an existing deployment, run the current `schema.sql` before deploying the functions. It adds the verified `student_name` and `assessment_mode` fields to sessions and results. Existing rows receive an empty name and `official` mode; new rows use the roster name captured by the Edge Function.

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
exam-content-private/grade7/questions.json
answer-keys-private/grade7/answer-key.json
student-data-private/grade7/roster.json
```

Question objects must have stable IDs and options:

```json
[
  { "id": "grade7-q1", "question": "...", "options": ["...", "...", "...", "..."] }
]
```

Answer-key objects must map question IDs to zero-based option indexes:

```json
{
  "grade7-q1": 1
}
```

Roster objects must contain the exact display name and a stable student ID:

```json
[
  { "studentId": "g7-001", "displayName": "Student Name", "active": true }
]
```

Do not upload the current `students-list.js` or `answer-key.js` files to a public repository. They contain personal data and answer keys.
