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

alter table public.exam_result_items enable row level security;
revoke all on public.exam_result_items from public, anon, authenticated;
grant all on public.exam_result_items to service_role;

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

revoke all on function public.record_exam_result_with_items(uuid, uuid, integer, integer, text, jsonb)
    from public, anon, authenticated;
grant execute on function public.record_exam_result_with_items(uuid, uuid, integer, integer, text, jsonb)
    to service_role;
