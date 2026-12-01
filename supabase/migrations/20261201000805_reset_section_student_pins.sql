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