-- Calendar-based date coordination (調整さん-style): each member marks the
-- dates they can go; the AI aggregates and the most-available date wins.

create table if not exists public.date_availability (
  group_id uuid not null references public.trip_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id, date)
);

create index if not exists date_availability_group_idx
  on public.date_availability (group_id);

alter table public.date_availability enable row level security;
grant select, insert, delete on public.date_availability to authenticated;

drop policy if exists "da_select_member" on public.date_availability;
create policy "da_select_member"
  on public.date_availability for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "da_insert_own" on public.date_availability;
create policy "da_insert_own"
  on public.date_availability for insert to authenticated
  with check (user_id = auth.uid() and public.is_group_member(group_id));

drop policy if exists "da_delete_own" on public.date_availability;
create policy "da_delete_own"
  on public.date_availability for delete to authenticated
  using (user_id = auth.uid());

alter publication supabase_realtime add table public.date_availability;
