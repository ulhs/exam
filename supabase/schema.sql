-- Private exam data model for the GitHub Pages frontend.
-- Run this only after reviewing the policies for your school deployment.

create table if not exists public.admin_users (
    user_id uuid primary key references auth.users(id) on delete cascade,
    role text not null default 'admin' check (role = 'admin'),
    created_at timestamptz not null default now()
);

create table if not exists public.exam_sessions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    grade text not null check (grade in ('7', '8', '9', '9-tle', '10')),
    student_id text not null,
    student_name text not null,
    assessment_mode text not null default 'official' check (assessment_mode in ('official', 'self-check')),
    started_at timestamptz not null default now(),
    submitted_at timestamptz,
    unique (id, user_id)
);

create table if not exists public.exam_results (
    id uuid primary key default gen_random_uuid(),
    session_id uuid not null,
    user_id uuid not null references auth.users(id) on delete cascade,
    grade text not null check (grade in ('7', '8', '9', '9-tle', '10')),
    student_id text not null,
    student_name text not null,
    assessment_mode text not null default 'official' check (assessment_mode in ('official', 'self-check')),
    score integer not null check (score >= 0),
    total integer not null check (total > 0),
    submitted_at timestamptz not null default now(),
    unique (session_id),
    foreign key (session_id, user_id)
        references public.exam_sessions(id, user_id)
        on delete restrict
);

alter table public.exam_sessions add column if not exists student_name text not null default '';
alter table public.exam_sessions add column if not exists assessment_mode text not null default 'official';
alter table public.exam_results add column if not exists student_name text not null default '';
alter table public.exam_results add column if not exists assessment_mode text not null default 'official';

alter table public.admin_users enable row level security;
alter table public.exam_sessions enable row level security;
alter table public.exam_results enable row level security;

drop policy if exists "Admins can read admin users" on public.admin_users;
create policy "Admins can read admin users"
on public.admin_users for select
to authenticated
using (user_id = auth.uid());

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

drop policy if exists "Public can read leaderboard results" on public.exam_results;
drop policy if exists "Public can read official leaderboard results" on public.exam_results;
create policy "Public can read leaderboard results"
on public.exam_results for select
to anon, authenticated
using (assessment_mode in ('official', 'self-check'));

insert into storage.buckets (id, name, public)
values
    ('exam-content-private', 'exam-content-private', false),
    ('answer-keys-private', 'answer-keys-private', false),
    ('student-data-private', 'student-data-private', false),
    ('exports-private', 'exports-private', false)
on conflict (id) do update set public = excluded.public;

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
create policy "Admins can manage private student data"
on storage.objects for all
to authenticated
using (
    bucket_id = 'student-data-private'
    and exists (select 1 from public.admin_users where user_id = auth.uid())
)
with check (
    bucket_id = 'student-data-private'
    and exists (select 1 from public.admin_users where user_id = auth.uid())
);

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
