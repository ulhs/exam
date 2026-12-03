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

alter table public.teacher_item_analysis_decisions enable row level security;
revoke all on public.teacher_item_analysis_decisions
    from public, anon, authenticated, service_role;
grant select, insert, delete on public.teacher_item_analysis_decisions
    to service_role;
