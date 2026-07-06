-- Personal tasks/持ち物 assigned to a member for a trip (e.g. "レンタカーを予約する",
-- "折りたたみ傘を持っていく"). Shown compactly at the bottom of that member's own
-- chat screen and chronologically on the home page — never shown as someone
-- else's private checklist.

create table if not exists public.member_tasks (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.trip_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  done boolean not null default false,
  due_date date,
  source text not null default 'manual' check (source in ('manual', 'auto')),
  created_at timestamptz not null default now()
);

create index if not exists member_tasks_group_idx on public.member_tasks (group_id);
create index if not exists member_tasks_user_idx on public.member_tasks (user_id);

alter table public.member_tasks enable row level security;
grant select, insert, update, delete on public.member_tasks to authenticated;

-- Any group member can see the group's task list (organizer visibility).
drop policy if exists "member_tasks_select_member" on public.member_tasks;
create policy "member_tasks_select_member"
  on public.member_tasks for select to authenticated
  using (public.is_group_member(group_id));

-- Any group member can assign a task (to themselves or someone else).
drop policy if exists "member_tasks_insert_member" on public.member_tasks;
create policy "member_tasks_insert_member"
  on public.member_tasks for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = auth.uid());

-- Only the assignee or whoever created it can check it off / edit it.
drop policy if exists "member_tasks_update_own" on public.member_tasks;
create policy "member_tasks_update_own"
  on public.member_tasks for update to authenticated
  using (user_id = auth.uid() or created_by = auth.uid())
  with check (user_id = auth.uid() or created_by = auth.uid());

drop policy if exists "member_tasks_delete_own" on public.member_tasks;
create policy "member_tasks_delete_own"
  on public.member_tasks for delete to authenticated
  using (user_id = auth.uid() or created_by = auth.uid());

alter publication supabase_realtime add table public.member_tasks;
