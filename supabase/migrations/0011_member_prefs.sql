-- Per-member preferences the AI infers from the chat (food/mobility/budget…),
-- so people don't have to fill in a free-text "considerations" field.
create table if not exists public.member_prefs (
  group_id uuid not null references public.trip_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id, label)
);

create index if not exists member_prefs_group_idx
  on public.member_prefs (group_id);

alter table public.member_prefs enable row level security;
grant select, insert, delete on public.member_prefs to authenticated;

drop policy if exists "member_prefs_select_member" on public.member_prefs;
create policy "member_prefs_select_member"
  on public.member_prefs for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "member_prefs_insert_own" on public.member_prefs;
create policy "member_prefs_insert_own"
  on public.member_prefs for insert to authenticated
  with check (user_id = auth.uid() and public.is_group_member(group_id));

drop policy if exists "member_prefs_delete_own" on public.member_prefs;
create policy "member_prefs_delete_own"
  on public.member_prefs for delete to authenticated
  using (user_id = auth.uid());
