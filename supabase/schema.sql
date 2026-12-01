-- TaskFlow database schema
-- Run this entire file in Supabase Dashboard > SQL Editor.
-- SECURITY: profiles.role is never user-editable. Promote the first admin manually
-- using the SQL snippet at the bottom after registering your own account.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  role text not null default 'employee' check (role in ('admin','employee')),
  status text not null default 'pending' check (status in ('pending','active','suspended')),
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '',
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  start_date date,
  deadline date not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.task_assignments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'assigned' check (status in ('assigned','in_progress','submitted','approved','revision')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(task_id, employee_id)
);

create table if not exists public.task_submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.task_assignments(id) on delete cascade,
  comment text not null default '',
  file_path text,
  review_status text not null default 'pending' check (review_status in ('pending','approved','revision')),
  review_note text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  submitted_at timestamptz not null default now(),
  constraint submission_has_proof check (char_length(trim(comment)) > 0 or file_path is not null)
);

create index if not exists idx_assignments_employee on public.task_assignments(employee_id);
create index if not exists idx_assignments_task on public.task_assignments(task_id);
create index if not exists idx_submissions_assignment on public.task_submissions(assignment_id);
create index if not exists idx_tasks_deadline on public.tasks(deadline);

-- Create a profile automatically for each new signup. Users cannot choose their own role.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, role, status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name',''),
    new.email,
    'employee',
    'pending'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Helper functions used by RLS. SECURITY DEFINER avoids recursive profile policies.
create or replace function public.current_user_role()
returns text language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and status = 'active') $$;

create or replace function public.is_task_assignee(task_uuid uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.task_assignments where task_id = task_uuid and employee_id = auth.uid()) $$;

create or replace function public.is_assignment_owner(assignment_uuid uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.task_assignments where id = assignment_uuid and employee_id = auth.uid()) $$;

alter table public.profiles enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignments enable row level security;
alter table public.task_submissions enable row level security;

-- Profiles
drop policy if exists "profiles read active workspace" on public.profiles;
create policy "profiles read active workspace" on public.profiles for select to authenticated
using (id = auth.uid() or (public.is_active_user() and public.current_user_role() = 'admin'));
drop policy if exists "admin update profiles" on public.profiles;
create policy "admin update profiles" on public.profiles for update to authenticated
using (public.is_active_user() and public.current_user_role() = 'admin')
with check (public.is_active_user() and public.current_user_role() = 'admin' and role = 'employee');
-- A user may update their own display name only; role/status/email are protected by column privileges.
revoke update on public.profiles from authenticated;
grant update (full_name, status) on public.profiles to authenticated;

-- Tasks
drop policy if exists "active users read tasks" on public.tasks;
create policy "active users read tasks" on public.tasks for select to authenticated
using (public.is_active_user() and (public.current_user_role() = 'admin' or public.is_task_assignee(id)));
drop policy if exists "admins create tasks" on public.tasks;
create policy "admins create tasks" on public.tasks for insert to authenticated
with check (public.is_active_user() and public.current_user_role() = 'admin' and created_by = auth.uid());
drop policy if exists "admins update tasks" on public.tasks;
create policy "admins update tasks" on public.tasks for update to authenticated
using (public.is_active_user() and public.current_user_role() = 'admin')
with check (public.is_active_user() and public.current_user_role() = 'admin');
drop policy if exists "admins delete tasks" on public.tasks;
create policy "admins delete tasks" on public.tasks for delete to authenticated
using (public.is_active_user() and public.current_user_role() = 'admin');

-- Assignments
drop policy if exists "read own or admin assignments" on public.task_assignments;
create policy "read own or admin assignments" on public.task_assignments for select to authenticated
using (public.is_active_user() and (employee_id = auth.uid() or public.current_user_role() = 'admin'));
drop policy if exists "admin creates assignments" on public.task_assignments;
create policy "admin creates assignments" on public.task_assignments for insert to authenticated
with check (public.is_active_user() and public.current_user_role() = 'admin');
drop policy if exists "admin or owner updates assignments" on public.task_assignments;
create policy "admin or owner updates assignments" on public.task_assignments for update to authenticated
using (public.is_active_user() and (public.current_user_role() = 'admin' or employee_id = auth.uid()))
with check (
  public.is_active_user()
  and (
    public.current_user_role() = 'admin'
    or (employee_id = auth.uid() and status in ('in_progress','submitted','revision'))
  )
);
drop policy if exists "admin deletes assignments" on public.task_assignments;
create policy "admin deletes assignments" on public.task_assignments for delete to authenticated
using (public.is_active_user() and public.current_user_role() = 'admin');

-- Limit assignment updates to status only (prevents changing the task/employee owner).
revoke update on public.task_assignments from authenticated;
grant update (status) on public.task_assignments to authenticated;

-- Submissions
drop policy if exists "read own or admin submissions" on public.task_submissions;
create policy "read own or admin submissions" on public.task_submissions for select to authenticated
using (public.is_active_user() and (public.is_assignment_owner(assignment_id) or public.current_user_role() = 'admin'));
drop policy if exists "employees submit own proof" on public.task_submissions;
create policy "employees submit own proof" on public.task_submissions for insert to authenticated
with check (
  public.is_active_user()
  and public.is_assignment_owner(assignment_id)
  and review_status = 'pending'
  and reviewed_by is null
);
drop policy if exists "admins review submissions" on public.task_submissions;
create policy "admins review submissions" on public.task_submissions for update to authenticated
using (public.is_active_user() and public.current_user_role() = 'admin')
with check (public.is_active_user() and public.current_user_role() = 'admin');

-- Storage: private bucket, max 10 MB, common proof document/image formats.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-proofs','task-proofs',false,10485760,
  array['image/jpeg','image/png','image/webp','application/pdf',
        'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/zip','application/x-zip-compressed'])
on conflict (id) do update set public=false, file_size_limit=10485760;

drop policy if exists "employee upload own proof" on storage.objects;
create policy "employee upload own proof" on storage.objects for insert to authenticated
with check (
  bucket_id = 'task-proofs'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.is_active_user()
  and public.is_assignment_owner(((storage.foldername(name))[2])::uuid)
);
drop policy if exists "owner or admin read proof" on storage.objects;
create policy "owner or admin read proof" on storage.objects for select to authenticated
using (
  bucket_id = 'task-proofs'
  and public.is_active_user()
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.current_user_role() = 'admin'
  )
);
drop policy if exists "owner or admin delete proof" on storage.objects;
create policy "owner or admin delete proof" on storage.objects for delete to authenticated
using (
  bucket_id = 'task-proofs'
  and public.is_active_user()
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.current_user_role() = 'admin'
  )
);

-- FIRST ADMIN SETUP:
-- 1) Sign up through TaskFlow.
-- 2) Find your auth user UUID in Authentication > Users.
-- 3) Replace the UUID below and run this statement once.
-- update public.profiles set role='admin', status='active' where id='YOUR-AUTH-USER-UUID';
