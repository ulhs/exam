-- Private exam data model for the GitHub Pages frontend.
-- Run this only after reviewing the policies for your school deployment.

create or replace function public.is_valid_exam_section(p_grade text, p_section text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $function$
    select case p_grade
        when '7' then p_section in ('general', 'salazar', 'balunto')
        when '8' then p_section in ('general', 'cuachon', 'diama')
        when '9' then p_section in ('general', 'aguas', 'laogan')
        when '10' then p_section in ('general', 'capili')
        when '11' then p_section in ('academics', 'techpro')
        when '12' then p_section in ('humss', 'fcs', 'css')
        else false
    end
$function$;

create table if not exists public.admin_users (
    user_id uuid primary key references auth.users(id) on delete cascade,
    role text not null default 'admin' check (role = 'admin'),
    created_at timestamptz not null default now()
);

create table if not exists public.student_roster (
    student_id_number text primary key check (length(trim(student_id_number)) > 0),
    full_name text not null check (length(trim(full_name)) > 0),
    sex text,
    grade_level text not null check (grade_level in ('7', '8', '9', '10', '11', '12')),
    section text not null,
    active boolean not null default true,
    updated_at timestamptz not null default now(),
    check (public.is_valid_exam_section(grade_level, section) and section <> 'general')
);

create index if not exists student_roster_grade_section_active_idx
    on public.student_roster (grade_level, section, active, full_name);

create table if not exists public.student_roster_imports (
    id bigint generated always as identity primary key,
    imported_by uuid not null references auth.users(id),
    imported_at timestamptz not null default now(),
    source_rows integer not null check (source_rows > 0),
    inserted_rows integer not null check (inserted_rows >= 0),
    updated_rows integer not null check (updated_rows >= 0),
    deactivated_rows integer not null check (deactivated_rows >= 0)
);

create or replace function public.import_student_roster(p_rows jsonb, p_imported_by uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
    source_rows integer;
    inserted_rows integer;
    updated_rows integer;
    deactivated_rows integer;
begin
    perform pg_advisory_xact_lock(hashtext('public.student_roster_import'));

    if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array' then
        raise exception 'Roster import must be a JSON array';
    end if;
    if jsonb_array_length(p_rows) = 0 then
        raise exception 'Roster import must contain at least one student row';
    end if;

    source_rows := jsonb_array_length(p_rows);
    if source_rows > 5000 then
        raise exception 'Roster import exceeds the maximum of 5000 rows';
    end if;

    if exists (
        select 1
        from jsonb_to_recordset(p_rows) as r(
            student_id_number text,
            full_name text,
            sex text,
            grade_level text,
            section text,
            active boolean
        )
        where nullif(trim(r.student_id_number), '') is null
           or nullif(trim(r.full_name), '') is null
           or r.grade_level not in ('7', '8', '9', '10', '11', '12')
           or not public.is_valid_exam_section(r.grade_level, r.section)
           or r.section = 'general'
           or r.active is null
    ) then
        raise exception 'Roster import contains a missing or invalid student field';
    end if;

    if exists (
        select 1
        from jsonb_to_recordset(p_rows) as r(
            student_id_number text,
            full_name text,
            sex text,
            grade_level text,
            section text,
            active boolean
        )
        group by trim(r.student_id_number)
        having count(*) > 1
    ) then
        raise exception 'Roster import contains duplicate Student ID Numbers';
    end if;

    select count(*) into inserted_rows
    from jsonb_to_recordset(p_rows) as r(
        student_id_number text,
        full_name text,
        sex text,
        grade_level text,
        section text,
        active boolean
    )
    left join public.student_roster as existing
        on existing.student_id_number = r.student_id_number
    where existing.student_id_number is null;

    select count(*) into updated_rows
    from jsonb_to_recordset(p_rows) as r(
        student_id_number text,
        full_name text,
        sex text,
        grade_level text,
        section text,
        active boolean
    )
    join public.student_roster as existing
        on existing.student_id_number = r.student_id_number;

    update public.student_roster as existing
    set active = false,
        updated_at = now()
    where existing.active
      and not exists (
          select 1
          from jsonb_to_recordset(p_rows) as r(
              student_id_number text,
              full_name text,
              sex text,
              grade_level text,
              section text,
              active boolean
          )
          where r.student_id_number = existing.student_id_number
      );
    get diagnostics deactivated_rows = row_count;

    insert into public.student_roster (
        student_id_number, full_name, sex, grade_level, section, active, updated_at
    )
    select
        trim(r.student_id_number),
        trim(r.full_name),
        nullif(trim(r.sex), ''),
        r.grade_level,
        r.section,
        r.active,
        now()
    from jsonb_to_recordset(p_rows) as r(
        student_id_number text,
        full_name text,
        sex text,
        grade_level text,
        section text,
        active boolean
    )
    on conflict (student_id_number) do update
    set full_name = excluded.full_name,
        sex = excluded.sex,
        grade_level = excluded.grade_level,
        section = excluded.section,
        active = excluded.active,
        updated_at = now();

    insert into public.student_roster_imports (
        imported_by, source_rows, inserted_rows, updated_rows, deactivated_rows
    )
    values (p_imported_by, source_rows, inserted_rows, updated_rows, deactivated_rows);

    return jsonb_build_object(
        'sourceRows', source_rows,
        'insertedRows', inserted_rows,
        'updatedRows', updated_rows,
        'deactivatedRows', deactivated_rows
    );
end
$function$;

revoke all on public.student_roster, public.student_roster_imports from anon, authenticated;
grant all on public.student_roster, public.student_roster_imports to service_role;
grant usage, select on sequence public.student_roster_imports_id_seq to service_role;
revoke all on function public.import_student_roster(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.import_student_roster(jsonb, uuid) to service_role;

create table if not exists public.student_credentials (
    student_id text primary key check (length(trim(student_id)) > 0),
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    section text not null,
    pin_hash text not null,
    must_change_pin boolean not null default true,
    updated_at timestamptz not null default now(),
    check (public.is_valid_exam_section(grade, section))
);

create table if not exists public.student_auth_sessions (
    user_id uuid primary key references auth.users(id) on delete cascade,
    student_id text not null references public.student_credentials(student_id) on delete cascade,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    section text not null,
    is_verified boolean not null default false,
    updated_at timestamptz not null default now(),
    check (public.is_valid_exam_section(grade, section))
);

create table if not exists public.student_pin_attempts (
    student_id text not null,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    section text not null,
    failed_attempts smallint not null default 0 check (failed_attempts >= 0),
    window_started_at timestamptz not null default now(),
    locked_until timestamptz,
    primary key (student_id, grade, section),
    check (public.is_valid_exam_section(grade, section))
);

create table if not exists public.student_pin_audit (
    id bigint generated always as identity primary key,
    student_id text not null,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    section text not null,
    action text not null check (action in ('initialize', 'reset')),
    admin_user_id uuid not null references auth.users(id),
    created_at timestamptz not null default now(),
    check (public.is_valid_exam_section(grade, section))
);

create table if not exists public.student_pin_reset_requests (
    id uuid primary key default gen_random_uuid(),
    student_id text not null,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    section text not null,
    requested_by uuid references auth.users(id) on delete set null,
    status text not null default 'pending' check (status in ('pending', 'resolved', 'dismissed')),
    requested_at timestamptz not null default now(),
    resolved_at timestamptz,
    resolved_by uuid references auth.users(id) on delete set null,
    check (public.is_valid_exam_section(grade, section))
);

create unique index if not exists student_pin_reset_requests_one_pending
    on public.student_pin_reset_requests (student_id, grade, section)
    where status = 'pending';

create table if not exists public.teacher_upload_history (
    id uuid primary key default gen_random_uuid(),
    uploaded_by uuid references auth.users(id) on delete set null,
    uploaded_by_email text,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    subject_code text not null,
    section text not null,
    term smallint not null check (term in (1, 2, 3)),
    action text not null check (action in ('upload', 'rollback')),
    previous_questions_path text,
    previous_answer_key_path text,
    created_at timestamptz not null default now(),
    check (public.is_valid_exam_section(grade, section))
);

    alter table public.teacher_upload_history add column if not exists uploaded_by_email text;

create table if not exists public.exam_subjects (
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    subject_code text not null check (subject_code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    subject_name text not null check (length(trim(subject_name)) > 0),
    is_active boolean not null default true,
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    primary key (grade, subject_code)
);

alter table public.teacher_upload_history
    drop constraint if exists teacher_upload_history_grade_subject_code_fkey;
alter table public.teacher_upload_history
    add constraint teacher_upload_history_grade_subject_code_fkey
    foreign key (grade, subject_code) references public.exam_subjects(grade, subject_code);

insert into public.exam_subjects (grade, subject_code, subject_name, is_active, sort_order)
values
    ('7', 've', 'Values Education', true, 10),
    ('8', 've', 'Values Education', true, 10),
    ('9', 've', 'Values Education', true, 10),
    ('9', 'tle', 'TLE', true, 20),
    ('10', 've', 'Values Education', true, 10),
    ('11', 've', 'Legacy subject', false, 999),
    ('12', 've', 'Legacy subject', false, 999)
on conflict (grade, subject_code) do nothing;

update public.exam_subjects
set subject_name = 'Values Education'
where grade in ('7', '8', '9', '10') and subject_code = 've';

create table if not exists public.teacher_assignments (
    user_id uuid not null references auth.users(id) on delete cascade,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    subject_code text not null default 've',
    section text not null default 'general',
    term smallint not null check (term in (1, 2, 3)),
    assigned_at timestamptz not null default now(),
    primary key (user_id, grade, subject_code, section, term),
    check (public.is_valid_exam_section(grade, section)),
    foreign key (grade, subject_code)
        references public.exam_subjects(grade, subject_code)
);

create table if not exists public.exam_sessions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    subject_code text not null default 've',
    section text not null default 'general',
    term smallint not null default 1 check (term in (1, 2, 3)),
    student_id text not null,
    student_name text not null,
    assessment_mode text not null default 'official' check (assessment_mode in ('official', 'self-check')),
    started_at timestamptz not null default now(),
    submitted_at timestamptz,
    unique (id, user_id),
    check (public.is_valid_exam_section(grade, section)),
    foreign key (grade, subject_code)
        references public.exam_subjects(grade, subject_code)
);

create table if not exists public.exam_results (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null,
    user_id uuid not null references auth.users(id) on delete cascade,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    subject_code text not null default 've',
    section text not null default 'general',
    term smallint not null default 1 check (term in (1, 2, 3)),
    student_id text not null,
    student_name text not null,
    assessment_mode text not null default 'official' check (assessment_mode in ('official', 'self-check')),
    score integer not null check (score >= 0),
    total integer not null check (total > 0),
    submitted_at timestamptz not null default now(),
    unique (session_id),
    foreign key (session_id, user_id)
        references public.exam_sessions(id, user_id)
        on delete restrict,
    check (public.is_valid_exam_section(grade, section)),
    foreign key (grade, subject_code)
        references public.exam_subjects(grade, subject_code)
);

create table if not exists public.exam_result_items (
    result_id uuid not null references public.exam_results(id) on delete cascade,
    question_id text not null check (length(btrim(question_id)) > 0),
    content_version text not null check (content_version ~ '^[0-9a-f]{64}$'),
    question_text text not null check (length(btrim(question_text)) > 0),
    competency text,
    options jsonb not null check (jsonb_typeof(options) = 'array'),
    correct_index smallint not null check (
        correct_index >= 0 and correct_index < jsonb_array_length(options)
    ),
    selected_index smallint,
    is_correct boolean not null,
    primary key (result_id, question_id),
    check (
        selected_index is null and not is_correct
        or selected_index is not null and is_correct = (selected_index = correct_index)
    ),
    check (
        selected_index is null
        or selected_index >= 0 and selected_index < jsonb_array_length(options)
    )
);

create index if not exists exam_result_items_content_version_idx
    on public.exam_result_items (content_version);

create table if not exists public.teacher_item_analysis_decisions (
    id uuid primary key default gen_random_uuid(),
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    subject_code text not null,
    section text not null,
    term smallint not null check (term in (1, 2, 3)),
    assessment_mode text not null check (assessment_mode in ('official', 'self-check')),
    content_version text not null check (content_version ~ '^[0-9a-f]{64}$'),
    target_type text not null check (target_type in ('item', 'competency')),
    target_id text not null check (length(btrim(target_id)) between 1 and 500),
    target_label text not null check (length(btrim(target_label)) between 1 and 500),
    decision text not null check (
        decision in ('retain', 'revise', 'investigate_key', 'reteach_competency')
    ),
    note text check (note is null or length(note) <= 1000),
    -- Preserve attribution if the teacher's Auth account is later removed.
    created_by uuid not null,
    created_at timestamptz not null default now(),
    check (
        (target_type = 'item' and decision in ('retain', 'revise', 'investigate_key'))
        or (target_type = 'competency' and decision = 'reteach_competency')
    ),
    check (public.is_valid_exam_section(grade, section)),
    foreign key (grade, subject_code)
        references public.exam_subjects(grade, subject_code)
);

create index if not exists teacher_item_analysis_decisions_scope_idx
    on public.teacher_item_analysis_decisions
    (grade, subject_code, section, term, assessment_mode, created_at desc);

create or replace function public.record_exam_result_with_items(
    p_session_id uuid,
    p_user_id uuid,
    p_score integer,
    p_total integer,
    p_content_version text,
    p_item_responses jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_session public.exam_sessions%rowtype;
    v_result_id uuid;
    v_calculated_score integer;
    v_submitted_at timestamptz := now();
begin
    if p_total is null or p_total <= 0 or p_score is null or p_score < 0 or p_score > p_total then
        raise exception 'Invalid result score';
    end if;
    if p_content_version is null or p_content_version !~ '^[0-9a-f]{64}$' or
       p_item_responses is null or jsonb_typeof(p_item_responses) <> 'array' or
       jsonb_array_length(p_item_responses) <> p_total then
        raise exception 'Invalid item response payload';
    end if;

    select *
    into v_session
    from public.exam_sessions
    where id = p_session_id and user_id = p_user_id
    for update;

    if not found or v_session.submitted_at is not null then
        raise exception 'Invalid or already submitted session';
    end if;

    select count(*)::integer
    into v_calculated_score
    from jsonb_array_elements(p_item_responses) as item(value)
    where item.value ->> 'is_correct' = 'true';

    if v_calculated_score <> p_score then
        raise exception 'Item responses do not match the result score';
    end if;

    insert into public.exam_results (
        session_id,
        user_id,
        grade,
        subject_code,
        section,
        term,
        student_id,
        student_id_number,
        student_name,
        assessment_mode,
        score,
        total,
        submitted_at
    )
    values (
        v_session.id,
        v_session.user_id,
        v_session.grade,
        v_session.subject_code,
        v_session.section,
        v_session.term,
        v_session.student_id_number,
        v_session.student_id_number,
        v_session.student_name,
        v_session.assessment_mode,
        p_score,
        p_total,
        v_submitted_at
    )
    returning id into v_result_id;

    insert into public.exam_result_items (
        result_id,
        question_id,
        content_version,
        question_text,
        competency,
        options,
        correct_index,
        selected_index,
        is_correct
    )
    select
        v_result_id,
        item.value ->> 'question_id',
        p_content_version,
        item.value ->> 'question_text',
        nullif(btrim(item.value ->> 'competency'), ''),
        item.value -> 'options',
        (item.value ->> 'correct_index')::smallint,
        case
            when item.value ->> 'selected_index' is null then null
            else (item.value ->> 'selected_index')::smallint
        end,
        (item.value ->> 'is_correct')::boolean
    from jsonb_array_elements(p_item_responses) as item(value);

    update public.exam_sessions
    set submitted_at = v_submitted_at
    where id = v_session.id and user_id = v_session.user_id;

    return v_result_id;
end
$function$;

alter table public.student_credentials add column if not exists student_id_number text;
alter table public.student_auth_sessions add column if not exists student_id_number text;
alter table public.student_pin_attempts add column if not exists student_id_number text;
alter table public.student_pin_audit add column if not exists student_id_number text;
alter table public.student_pin_reset_requests add column if not exists student_id_number text;
alter table public.exam_sessions add column if not exists student_id_number text;
alter table public.exam_results add column if not exists student_id_number text;

update public.student_credentials set student_id_number = student_id where student_id_number is null;
update public.student_auth_sessions set student_id_number = student_id where student_id_number is null;
update public.student_pin_attempts set student_id_number = student_id where student_id_number is null;
update public.student_pin_audit set student_id_number = student_id where student_id_number is null;
update public.student_pin_reset_requests set student_id_number = student_id where student_id_number is null;
update public.exam_sessions set student_id_number = student_id where student_id_number is null;
update public.exam_results set student_id_number = student_id where student_id_number is null;

create or replace function public.sync_student_id_number()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
    legacy_value text;
    canonical_value text;
    legacy_changed boolean;
    canonical_changed boolean;
begin
    legacy_value := to_jsonb(new) ->> tg_argv[0];
    canonical_value := to_jsonb(new) ->> 'student_id_number';

    if tg_op = 'UPDATE' then
        legacy_changed := (to_jsonb(old) ->> tg_argv[0]) is distinct from legacy_value;
        canonical_changed := (to_jsonb(old) ->> 'student_id_number') is distinct from canonical_value;

        if legacy_changed and canonical_changed and legacy_value is distinct from canonical_value then
            raise exception 'student_id and student_id_number must match';
        elsif legacy_changed then
            canonical_value := legacy_value;
        elsif canonical_changed then
            legacy_value := canonical_value;
        elsif canonical_value is null then
            canonical_value := legacy_value;
        elsif legacy_value is null then
            legacy_value := canonical_value;
        elsif legacy_value is distinct from canonical_value then
            raise exception 'student_id and student_id_number must match';
        end if;
    elsif canonical_value is null then
        canonical_value := legacy_value;
    elsif legacy_value is null then
        legacy_value := canonical_value;
    elsif legacy_value is distinct from canonical_value then
        raise exception 'student_id and student_id_number must match';
    end if;

    new := jsonb_populate_record(
        new,
        jsonb_build_object(tg_argv[0], legacy_value, 'student_id_number', canonical_value)
    );
    return new;
end
$function$;

drop trigger if exists student_credentials_sync_student_id_number on public.student_credentials;
create trigger student_credentials_sync_student_id_number
before insert or update on public.student_credentials
for each row execute function public.sync_student_id_number('student_id');
drop trigger if exists student_auth_sessions_sync_student_id_number on public.student_auth_sessions;
create trigger student_auth_sessions_sync_student_id_number
before insert or update on public.student_auth_sessions
for each row execute function public.sync_student_id_number('student_id');
drop trigger if exists student_pin_attempts_sync_student_id_number on public.student_pin_attempts;
create trigger student_pin_attempts_sync_student_id_number
before insert or update on public.student_pin_attempts
for each row execute function public.sync_student_id_number('student_id');
drop trigger if exists student_pin_audit_sync_student_id_number on public.student_pin_audit;
create trigger student_pin_audit_sync_student_id_number
before insert or update on public.student_pin_audit
for each row execute function public.sync_student_id_number('student_id');
drop trigger if exists student_pin_reset_requests_sync_student_id_number on public.student_pin_reset_requests;
create trigger student_pin_reset_requests_sync_student_id_number
before insert or update on public.student_pin_reset_requests
for each row execute function public.sync_student_id_number('student_id');
drop trigger if exists exam_sessions_sync_student_id_number on public.exam_sessions;
create trigger exam_sessions_sync_student_id_number
before insert or update on public.exam_sessions
for each row execute function public.sync_student_id_number('student_id');
drop trigger if exists exam_results_sync_student_id_number on public.exam_results;
create trigger exam_results_sync_student_id_number
before insert or update on public.exam_results
for each row execute function public.sync_student_id_number('student_id');

alter table public.student_credentials alter column student_id_number set not null;
alter table public.student_auth_sessions alter column student_id_number set not null;
alter table public.student_pin_attempts alter column student_id_number set not null;
alter table public.student_pin_audit alter column student_id_number set not null;
alter table public.student_pin_reset_requests alter column student_id_number set not null;
alter table public.exam_sessions alter column student_id_number set not null;
alter table public.exam_results alter column student_id_number set not null;

create unique index if not exists student_credentials_student_id_number_key
    on public.student_credentials (student_id_number);
create unique index if not exists student_pin_attempts_student_id_number_key
    on public.student_pin_attempts (student_id_number, grade, section);
create unique index if not exists student_pin_reset_requests_one_pending_student_id_number
    on public.student_pin_reset_requests (student_id_number, grade, section)
    where status = 'pending';

create table if not exists public.student_id_aliases (
    legacy_student_id text not null check (length(trim(legacy_student_id)) > 0),
    student_id_number text not null references public.student_credentials(student_id_number) on update cascade on delete cascade,
    grade text not null check (grade in ('7', '8', '9', '10', '11', '12')),
    section text not null,
    created_at timestamptz not null default now(),
    primary key (legacy_student_id, grade, section),
    check (public.is_valid_exam_section(grade, section))
);

alter table public.student_auth_sessions
    drop constraint if exists student_auth_sessions_student_id_number_fkey;
alter table public.student_auth_sessions
    add constraint student_auth_sessions_student_id_number_fkey
    foreign key (student_id_number)
    references public.student_credentials(student_id_number)
    on update cascade
    on delete cascade;

alter table public.student_auth_sessions
    drop constraint if exists student_auth_sessions_student_id_fkey;
alter table public.student_auth_sessions
    add constraint student_auth_sessions_student_id_fkey
    foreign key (student_id)
    references public.student_credentials(student_id)
    on update cascade
    on delete cascade;

create table if not exists public.quiz_settings (
    id integer primary key check (id = 1),
    timer_enabled boolean not null default false,
    duration_minutes integer not null default 30 check (duration_minutes >= 1),
    warning_minutes integer not null default 5 check (warning_minutes >= 1 and warning_minutes < duration_minutes),
    updated_at timestamptz not null default now()
);

insert into public.quiz_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.exam_sessions add column if not exists student_name text not null default '';
alter table public.exam_sessions add column if not exists assessment_mode text not null default 'official';
alter table public.exam_sessions add column if not exists term smallint not null default 1 check (term in (1, 2, 3));
alter table public.exam_results add column if not exists student_name text not null default '';
alter table public.exam_results add column if not exists assessment_mode text not null default 'official';
alter table public.exam_results add column if not exists term smallint not null default 1 check (term in (1, 2, 3));

create or replace function public.reset_student_pin(
    p_student_id_number text,
    p_grade text,
    p_section text,
    p_pin_hash text,
    p_admin_user_id uuid,
    p_request_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
    pending_request public.student_pin_reset_requests%rowtype;
begin
    perform pg_advisory_xact_lock(hashtext('public.student_roster_import'));

    if p_request_id is not null then
        select *
        into pending_request
        from public.student_pin_reset_requests
        where id = p_request_id
          and status = 'pending'
        for update;

        if not found
           or pending_request.student_id_number is distinct from p_student_id_number
           or pending_request.grade is distinct from p_grade
           or pending_request.section is distinct from p_section then
            return false;
        end if;
    end if;

    insert into public.student_credentials (
        student_id,
        student_id_number,
        grade,
        section,
        pin_hash,
        must_change_pin,
        updated_at
    )
    values (
        p_student_id_number,
        p_student_id_number,
        p_grade,
        p_section,
        p_pin_hash,
        true,
        now()
    )
    on conflict (student_id) do update
    set student_id_number = excluded.student_id_number,
        grade = excluded.grade,
        section = excluded.section,
        pin_hash = excluded.pin_hash,
        must_change_pin = true,
        updated_at = excluded.updated_at;

    delete from public.student_auth_sessions
    where student_id_number = p_student_id_number;

    delete from public.student_pin_attempts
    where student_id_number = p_student_id_number
      and grade = p_grade
      and section = p_section;

    insert into public.student_pin_audit (
        student_id,
        student_id_number,
        grade,
        section,
        action,
        admin_user_id
    )
    values (
        p_student_id_number,
        p_student_id_number,
        p_grade,
        p_section,
        'reset',
        p_admin_user_id
    );

    if p_request_id is not null then
        update public.student_pin_reset_requests
        set status = 'resolved',
            resolved_at = now(),
            resolved_by = p_admin_user_id
        where id = p_request_id
          and status = 'pending';
    end if;

    return true;
end
$function$;

revoke all on function public.reset_student_pin(text, text, text, text, uuid, uuid)
    from public, anon, authenticated;
grant execute on function public.reset_student_pin(text, text, text, text, uuid, uuid)
    to service_role;

create or replace function public.initialize_section_student_pins(
    p_grade text,
    p_section text,
    p_credentials jsonb,
    p_admin_user_id uuid
)
returns text[]
language plpgsql
security definer
set search_path = ''
as $function$
declare
    initialized_student_ids text[];
    credential_count integer;
begin
    if p_grade is null
       or p_section is null
       or p_grade not in ('7', '8', '9', '10', '11', '12')
       or not public.is_valid_exam_section(p_grade, p_section)
       or p_section = 'general' then
        raise exception 'Choose a valid grade and named section';
    end if;
    if p_credentials is null or jsonb_typeof(p_credentials) is distinct from 'array' then
        raise exception 'Section PIN initialization credentials must be a JSON array';
    end if;
    credential_count := jsonb_array_length(p_credentials);
    if credential_count < 1 or credential_count > 5000 then
        raise exception 'Section PIN initialization must include between 1 and 5000 students';
    end if;
    if not exists (
        select 1
        from public.admin_users
        where user_id = p_admin_user_id
    ) then
        raise exception 'A valid administrator is required';
    end if;

    perform pg_advisory_xact_lock(hashtext('public.student_roster_import'));

    if exists (
        select 1
        from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
        where nullif(trim(r.student_id_number), '') is null
           or r.student_id_number is distinct from trim(r.student_id_number)
           or r.pin_hash is null
           or r.pin_hash !~ '^pbkdf2-sha256\$310000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$'
    ) then
        raise exception 'Section PIN initialization contains an invalid student ID or PIN hash';
    end if;
    if exists (
        select 1
        from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
        group by r.student_id_number
        having count(*) > 1
    ) then
        raise exception 'Section PIN initialization contains duplicate student IDs';
    end if;
    if exists (
        select 1
        from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
        where not exists (
            select 1
            from public.student_roster as roster
            where roster.student_id_number = r.student_id_number
              and roster.grade_level = p_grade
              and roster.section = p_section
              and roster.active
        )
    ) then
        raise exception 'A student is no longer active in the selected section';
    end if;

    with inserted as (
        insert into public.student_credentials (
            student_id,
            student_id_number,
            grade,
            section,
            pin_hash,
            must_change_pin,
            updated_at
        )
        select
            r.student_id_number,
            r.student_id_number,
            p_grade,
            p_section,
            r.pin_hash,
            true,
            now()
        from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
        on conflict (student_id) do nothing
        returning student_id_number
    ), audit_rows as (
        insert into public.student_pin_audit (
            student_id,
            student_id_number,
            grade,
            section,
            action,
            admin_user_id
        )
        select
            inserted.student_id_number,
            inserted.student_id_number,
            p_grade,
            p_section,
            'initialize',
            p_admin_user_id
        from inserted
        returning student_id_number
    )
    select coalesce(
        array_agg(inserted.student_id_number order by inserted.student_id_number),
        array[]::text[]
    )
    into initialized_student_ids
    from inserted;

    return initialized_student_ids;
end
$function$;

revoke all on function public.initialize_section_student_pins(text, text, jsonb, uuid)
    from public, anon, authenticated;
grant execute on function public.initialize_section_student_pins(text, text, jsonb, uuid)
    to service_role;

create or replace function public.reset_section_student_pins(
    p_grade text,
    p_section text,
    p_credentials jsonb,
    p_admin_user_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
    active_student_count integer;
    credential_count integer;
begin
    if p_grade is null
       or p_section is null
       or p_grade not in ('7', '8', '9', '10', '11', '12')
       or not public.is_valid_exam_section(p_grade, p_section)
       or p_section = 'general' then
        raise exception 'Choose a valid grade and named section';
    end if;
    if p_credentials is null or jsonb_typeof(p_credentials) is distinct from 'array' then
        raise exception 'Section PIN reset credentials must be a JSON array';
    end if;
    credential_count := jsonb_array_length(p_credentials);
    if credential_count < 1 or credential_count > 5000 then
        raise exception 'Section PIN reset must include between 1 and 5000 students';
    end if;
    if not exists (
        select 1
        from public.admin_users
        where user_id = p_admin_user_id
    ) then
        raise exception 'A valid administrator is required';
    end if;

    perform pg_advisory_xact_lock(hashtext('public.student_roster_import'));

    if exists (
        select 1
        from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
        where nullif(trim(r.student_id_number), '') is null
           or r.student_id_number is distinct from trim(r.student_id_number)
           or r.pin_hash is null
           or r.pin_hash !~ '^pbkdf2-sha256\$310000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$'
    ) then
        raise exception 'Section PIN reset contains an invalid student ID or PIN hash';
    end if;
    if exists (
        select 1
        from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
        group by r.student_id_number
        having count(*) > 1
    ) then
        raise exception 'Section PIN reset contains duplicate student IDs';
    end if;

    select count(*) into active_student_count
    from public.student_roster as roster
    where roster.grade_level = p_grade
      and roster.section = p_section
      and roster.active;

    if active_student_count = 0 or active_student_count <> credential_count then
        raise exception 'The active roster changed after PIN reset preview; refresh and try again';
    end if;
    if exists (
        select 1
        from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
        where not exists (
            select 1
            from public.student_roster as roster
            where roster.student_id_number = r.student_id_number
              and roster.grade_level = p_grade
              and roster.section = p_section
              and roster.active
        )
    ) or exists (
        select 1
        from public.student_roster as roster
        where roster.grade_level = p_grade
          and roster.section = p_section
          and roster.active
          and not exists (
              select 1
              from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
              where r.student_id_number = roster.student_id_number
          )
    ) then
        raise exception 'The active roster changed after PIN reset preview; refresh and try again';
    end if;

    insert into public.student_credentials (
        student_id,
        student_id_number,
        grade,
        section,
        pin_hash,
        must_change_pin,
        updated_at
    )
    select
        r.student_id_number,
        r.student_id_number,
        p_grade,
        p_section,
        r.pin_hash,
        true,
        now()
    from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
    on conflict (student_id) do update
    set student_id_number = excluded.student_id_number,
        grade = excluded.grade,
        section = excluded.section,
        pin_hash = excluded.pin_hash,
        must_change_pin = true,
        updated_at = excluded.updated_at;

    delete from public.student_auth_sessions as auth_session
    where auth_session.student_id_number in (
        select r.student_id_number
        from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
    );

    delete from public.student_pin_attempts as attempts
    where attempts.grade = p_grade
      and attempts.section = p_section
      and attempts.student_id_number in (
          select r.student_id_number
          from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
      );

    insert into public.student_pin_audit (
        student_id,
        student_id_number,
        grade,
        section,
        action,
        admin_user_id
    )
    select
        r.student_id_number,
        r.student_id_number,
        p_grade,
        p_section,
        'reset',
        p_admin_user_id
    from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text);

    update public.student_pin_reset_requests as requests
    set status = 'resolved',
        resolved_at = now(),
        resolved_by = p_admin_user_id
    where requests.grade = p_grade
      and requests.section = p_section
      and requests.status = 'pending'
      and requests.student_id_number in (
          select r.student_id_number
          from jsonb_to_recordset(p_credentials) as r(student_id_number text, pin_hash text)
      );

    return active_student_count;
end
$function$;

revoke all on function public.reset_section_student_pins(text, text, jsonb, uuid)
    from public, anon, authenticated;
grant execute on function public.reset_section_student_pins(text, text, jsonb, uuid)
    to service_role;

alter table public.admin_users enable row level security;
alter table public.student_roster enable row level security;
alter table public.student_roster_imports enable row level security;
alter table public.student_credentials enable row level security;
alter table public.student_id_aliases enable row level security;
alter table public.student_auth_sessions enable row level security;
alter table public.student_pin_attempts enable row level security;
alter table public.student_pin_audit enable row level security;
alter table public.student_pin_reset_requests enable row level security;
alter table public.teacher_upload_history enable row level security;
alter table public.exam_subjects enable row level security;
alter table public.teacher_assignments enable row level security;
alter table public.exam_sessions enable row level security;
alter table public.exam_results enable row level security;
alter table public.exam_result_items enable row level security;
alter table public.teacher_item_analysis_decisions enable row level security;
alter table public.quiz_settings enable row level security;

revoke all on public.student_credentials, public.student_auth_sessions, public.student_pin_attempts, public.student_pin_audit,
    public.student_pin_reset_requests, public.teacher_upload_history
    from anon, authenticated;
grant all on public.student_credentials, public.student_auth_sessions, public.student_pin_attempts, public.student_pin_audit,
    public.student_pin_reset_requests, public.teacher_upload_history
    to service_role;
revoke all on public.student_id_aliases from anon, authenticated;
grant all on public.student_id_aliases to service_role;
revoke all on public.exam_result_items from public, anon, authenticated;
grant all on public.exam_result_items to service_role;
revoke all on public.teacher_item_analysis_decisions
    from public, anon, authenticated, service_role;
grant select, insert, delete on public.teacher_item_analysis_decisions
    to service_role;
revoke all on function public.record_exam_result_with_items(uuid, uuid, integer, integer, text, jsonb)
    from public, anon, authenticated;
grant execute on function public.record_exam_result_with_items(uuid, uuid, integer, integer, text, jsonb)
    to service_role;

grant select on public.exam_subjects to anon, authenticated;
grant insert, update on public.exam_subjects to authenticated;

drop policy if exists "Public can read active exam subjects" on public.exam_subjects;
create policy "Public can read active exam subjects"
on public.exam_subjects for select
to anon, authenticated
using (is_active);

drop policy if exists "Admins can manage exam subjects" on public.exam_subjects;
create policy "Admins can manage exam subjects"
on public.exam_subjects for all
to authenticated
using (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
))
with check (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
));

drop policy if exists "Admins can read all exam subjects" on public.exam_subjects;
create policy "Admins can read all exam subjects"
on public.exam_subjects for select
to authenticated
using (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
));

alter table public.teacher_assignments add column if not exists section text not null default 'general';
alter table public.teacher_assignments add column if not exists subject_code text not null default 've';
alter table public.teacher_assignments drop constraint if exists teacher_assignments_pkey;
alter table public.teacher_assignments drop constraint if exists teacher_assignments_grade_check;
update public.teacher_assignments
set grade = '9', subject_code = 'tle'
where grade = '9-tle';
alter table public.teacher_assignments add constraint teacher_assignments_grade_check
    check (grade in ('7', '8', '9', '10', '11', '12'));
alter table public.teacher_assignments drop constraint if exists teacher_assignments_check;
alter table public.teacher_assignments drop constraint if exists teacher_assignments_section_check;
alter table public.teacher_assignments add constraint teacher_assignments_section_check
    check (public.is_valid_exam_section(grade, section));
alter table public.teacher_assignments drop constraint if exists teacher_assignments_grade_subject_code_fkey;
alter table public.teacher_assignments add constraint teacher_assignments_grade_subject_code_fkey
    foreign key (grade, subject_code) references public.exam_subjects(grade, subject_code);
alter table public.teacher_assignments add constraint teacher_assignments_pkey
    primary key (user_id, grade, subject_code, section, term);

alter table public.exam_sessions add column if not exists section text not null default 'general';
alter table public.exam_sessions add column if not exists subject_code text not null default 've';
alter table public.exam_sessions drop constraint if exists exam_sessions_grade_check;
update public.exam_sessions
set grade = '9', subject_code = 'tle'
where grade = '9-tle';
alter table public.exam_sessions add constraint exam_sessions_grade_check
    check (grade in ('7', '8', '9', '10', '11', '12'));
alter table public.exam_sessions drop constraint if exists exam_sessions_check;
alter table public.exam_sessions drop constraint if exists exam_sessions_section_check;
alter table public.exam_sessions add constraint exam_sessions_section_check
    check (public.is_valid_exam_section(grade, section));
alter table public.exam_sessions drop constraint if exists exam_sessions_grade_subject_code_fkey;
alter table public.exam_sessions add constraint exam_sessions_grade_subject_code_fkey
    foreign key (grade, subject_code) references public.exam_subjects(grade, subject_code);

alter table public.exam_results add column if not exists section text not null default 'general';
alter table public.exam_results add column if not exists subject_code text not null default 've';
alter table public.exam_results drop constraint if exists exam_results_grade_check;
update public.exam_results
set grade = '9', subject_code = 'tle'
where grade = '9-tle';
alter table public.exam_results add constraint exam_results_grade_check
    check (grade in ('7', '8', '9', '10', '11', '12'));
alter table public.exam_results drop constraint if exists exam_results_check;
alter table public.exam_results drop constraint if exists exam_results_section_check;
alter table public.exam_results add constraint exam_results_section_check
    check (public.is_valid_exam_section(grade, section));
alter table public.exam_results drop constraint if exists exam_results_grade_subject_code_fkey;
alter table public.exam_results add constraint exam_results_grade_subject_code_fkey
    foreign key (grade, subject_code) references public.exam_subjects(grade, subject_code);

drop policy if exists "Admins can read admin users" on public.admin_users;
create policy "Admins can read admin users"
on public.admin_users for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Teachers can read own assignments" on public.teacher_assignments;
create policy "Teachers can read own assignments"
on public.teacher_assignments for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Admins can manage teacher assignments" on public.teacher_assignments;
create policy "Admins can manage teacher assignments"
on public.teacher_assignments for all
to authenticated
using (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
))
with check (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
));

drop policy if exists "Students can read their own sessions" on public.exam_sessions;
create policy "Students can read their own sessions"
on public.exam_sessions for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Admins can read all sessions" on public.exam_sessions;
create policy "Admins can read all sessions"
on public.exam_sessions for select
to authenticated
using (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
));

drop policy if exists "Students can read their own results" on public.exam_results;
create policy "Students can read their own results"
on public.exam_results for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Admins can read all results" on public.exam_results;
create policy "Admins can read all results"
on public.exam_results for select
to authenticated
using (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
));

drop policy if exists "Admins can delete results" on public.exam_results;
create policy "Admins can delete results"
on public.exam_results for delete
to authenticated
using (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
));

drop policy if exists "Public can read leaderboard results" on public.exam_results;
drop policy if exists "Public can read official leaderboard results" on public.exam_results;

drop function if exists public.get_public_leaderboard(text, text);

create or replace function public.get_public_leaderboard(
    p_grade text,
    p_subject_code text,
    p_section text,
    p_term integer,
    p_mode text
)
returns table (
    student_name text,
    score integer,
    total integer,
    submitted_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
    select ranked.student_name, ranked.score, ranked.total, ranked.submitted_at
    from (
        select
            result.student_name,
            result.score,
            result.total,
            result.submitted_at,
            row_number() over (
                partition by result.grade, result.subject_code, result.section, result.term, result.student_id_number
                order by result.score desc, result.submitted_at asc
            ) as attempt_rank
        from public.exam_results as result
        where result.grade = p_grade
                    and result.subject_code = p_subject_code
          and result.section = p_section
          and result.term = p_term
          and result.assessment_mode = p_mode
                    and public.is_valid_exam_section(p_grade, p_section)
          and p_term in (1, 2, 3)
          and p_mode in ('official', 'self-check')
    ) as ranked
    where ranked.attempt_rank = 1
    order by ranked.score desc, ranked.submitted_at asc
    limit 10
$function$;

revoke all on function public.get_public_leaderboard(text, text, text, integer, text) from public;
grant execute on function public.get_public_leaderboard(text, text, text, integer, text) to anon, authenticated;

create or replace function public.get_public_leaderboard(p_grade text, p_section text, p_term integer, p_mode text)
returns table (
    student_name text,
    score integer,
    total integer,
    submitted_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
    select * from public.get_public_leaderboard(
        case when p_grade = '9-tle' then '9' else p_grade end,
        case when p_grade = '9-tle' then 'tle' else 've' end,
        p_section,
        p_term,
        p_mode
    )
$function$;

revoke all on function public.get_public_leaderboard(text, text, integer, text) from public;
grant execute on function public.get_public_leaderboard(text, text, integer, text) to anon, authenticated;

create or replace function public.get_public_leaderboard(p_grade text, p_term integer, p_mode text)
returns table (
    student_name text,
    score integer,
    total integer,
    submitted_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
    select * from public.get_public_leaderboard(
        case when p_grade = '9-tle' then '9' else p_grade end,
        case when p_grade = '9-tle' then 'tle' else 've' end,
        'general',
        p_term,
        p_mode
    )
$function$;

revoke all on function public.get_public_leaderboard(text, integer, text) from public;
grant execute on function public.get_public_leaderboard(text, integer, text) to anon, authenticated;

create or replace function public.get_public_leaderboard(p_grade text, p_mode text)
returns table (
    student_name text,
    score integer,
    total integer,
    submitted_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
    select * from public.get_public_leaderboard(p_grade, 1, p_mode)
$function$;

revoke all on function public.get_public_leaderboard(text, text) from public;
grant execute on function public.get_public_leaderboard(text, text) to anon, authenticated;

drop policy if exists "Public can read quiz timer settings" on public.quiz_settings;
create policy "Public can read quiz timer settings"
on public.quiz_settings for select
to anon, authenticated
using (true);

drop policy if exists "Admins can manage quiz timer settings" on public.quiz_settings;
create policy "Admins can manage quiz timer settings"
on public.quiz_settings for all
to authenticated
using (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
))
with check (exists (
    select 1 from public.admin_users
    where user_id = auth.uid()
));

insert into storage.buckets (id, name, public)
values
    ('exam-content-private', 'exam-content-private', false),
    ('answer-keys-private', 'answer-keys-private', false),
    ('exports-private', 'exports-private', false),
    ('tos-private', 'tos-private', false)
on conflict (id) do update set public = excluded.public;

drop policy if exists "Block browser access to private TOS" on storage.objects;
create policy "Block browser access to private TOS"
on storage.objects as restrictive for all
to anon, authenticated
using (bucket_id <> 'tos-private')
with check (bucket_id <> 'tos-private');

drop policy if exists "Admins can manage private exam content" on storage.objects;
create policy "Admins can manage private exam content"
on storage.objects for all
to authenticated
using (
    bucket_id = 'exam-content-private'
    and exists (select 1 from public.admin_users where user_id = auth.uid())
)
with check (
    bucket_id = 'exam-content-private'
    and exists (select 1 from public.admin_users where user_id = auth.uid())
);

drop policy if exists "Admins can manage private answer keys" on storage.objects;
create policy "Admins can manage private answer keys"
on storage.objects for all
to authenticated
using (
    bucket_id = 'answer-keys-private'
    and exists (select 1 from public.admin_users where user_id = auth.uid())
)
with check (
    bucket_id = 'answer-keys-private'
    and exists (select 1 from public.admin_users where user_id = auth.uid())
);

drop policy if exists "Admins can manage private student data" on storage.objects;

drop policy if exists "Admins can manage private exports" on storage.objects;
create policy "Admins can manage private exports"
on storage.objects for all
to authenticated
using (
    bucket_id = 'exports-private'
    and exists (select 1 from public.admin_users where user_id = auth.uid())
)
with check (
    bucket_id = 'exports-private'
    and exists (select 1 from public.admin_users where user_id = auth.uid())
);
