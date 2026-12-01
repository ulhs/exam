# Production rollout plan: section-wide PIN reset

**Status (2026-12-01):** The baseline was recorded in migration history, the section PIN feature migration was applied, and `exam-admin` was deployed. GitHub Pages has not been published.

## Verified production state

- Linked project: `Term-Exam` (`bwcqqpuvpwqxlkvzimtp`), active and healthy.
- The remote `supabase_migrations.schema_migrations` history now records `20261130095634` and `20261201000805`.
- Before the baseline repair, `supabase db push --linked --dry-run` listed both the local replay baseline (`20261130095634_initial_assessment_schema.sql`) and the feature migration (`20261201000805_reset_section_student_pins.sql`).
- The live database has the PIN tables and columns required by the feature. Before the feature migration, its `reset_student_pin` RPC was service-role-only but did not take the roster advisory lock; the migration added that lock.
- The live schema intentionally remains the production reference for this rollout. The comparison found known differences from the local replay baseline:
  - `exam_sessions.started_at` and `submitted_at` use `timestamp without time zone`, while the local baseline uses `timestamptz`.
  - The live `exam_sessions` and `exam_results` lack the baseline's `assessment_mode` check constraints.
  - `student_name` defaults differ from the baseline.
- The baseline was marked applied in migration history without executing its SQL, preserving these live differences.
- The feature migration is applied. The two section PIN RPCs exist, are executable only by `service_role`, and share the roster advisory lock with `reset_student_pin`.
- The updated `exam-admin` function is active in production at version 10; `STUDENT_PIN_PEPPER` was confirmed configured without exposing its value.
- A local logical database backup of `public`, `auth`, `storage`, and `supabase_migrations` schema/data was encrypted with Windows DPAPI and verified. Storage object binaries and managed platform configuration are not included.

Do not convert timestamps or otherwise align these unrelated differences as part of the PIN-reset rollout. The meaning of the existing timezone-naive timestamps has not been established.

## Deployment record and remaining steps

1. **Complete:** Reconfirmed project ref `bwcqqpuvpwqxlkvzimtp`, captured and verified the encrypted backup, and repeated migration-list and schema-diff checks.
2. **Complete:** With approval to preserve the live schema, recorded the local replay baseline as applied without executing its SQL:

   ```powershell
   supabase migration repair 20261130095634 --status applied --linked
   ```

   This updated migration bookkeeping only; it did not reconcile the live schema to `schema.sql`. Keep the differences documented and do not treat this repair as proof that the schemas are identical.
3. **Complete:** Verified the migration queue listed only `20261201000805_reset_section_student_pins.sql`.
4. **Complete:** Applied only the feature migration with Vault syncing skipped:

   ```powershell
   supabase db push --linked --skip-vault
   ```

   `--skip-vault` avoided syncing local Vault configuration as an unrelated side effect.
5. **Complete:** `supabase migration list --linked` confirmed both versions are recorded. The two section PIN RPCs and updated `reset_student_pin` are service-role-only and take the roster lock. No real section was reset as a smoke test.
6. **Complete:** Confirmed the server-only `STUDENT_PIN_PEPPER` secret is configured and deployed `exam-admin`:

   ```powershell
   supabase functions deploy exam-admin --project-ref bwcqqpuvpwqxlkvzimtp --no-verify-jwt
   ```

7. **Pending (user-owned):** Audit the full current worktree for secrets and private data, then publish the frontend changes to `main`. The existing Pages workflow copies only its explicit public-file allowlist; it does not copy `supabase/`, `docs/`, or private data. Verify the Pages workflow succeeds before announcing availability.
8. **Pending:** Confirm the admin dashboard loads, the section preview returns the expected active count, and authorization rejects non-admin users. Do not run a production reset just to test deployment; perform a real reset only when an administrator intends to rotate that section's credentials and can privately deliver the resulting CSV.

## Stop conditions

- Never run `supabase db push --linked` while the initial baseline is still pending.
- Stop if the remote migration history or diff changes after the review.
- Stop if a timestamp conversion or schema alignment is proposed without an authoritative decision about existing timestamp semantics.
- Do not publish until the complete current worktree has been reviewed for private data and accidental secrets.
