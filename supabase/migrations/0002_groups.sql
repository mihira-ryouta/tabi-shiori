-- Step 2: trip groups, membership, invites.

create table if not exists public.trip_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  destination text,
  start_date date,
  end_date date,
  owner_id uuid not null references auth.users (id) on delete cascade,
  invite_code text not null unique default encode(gen_random_bytes(6), 'hex'),
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.trip_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member', -- 'owner' | 'member'
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

alter table public.trip_groups enable row level security;
alter table public.group_members enable row level security;

grant select, insert, update, delete on public.trip_groups to authenticated;
grant select, insert, update, delete on public.group_members to authenticated;

-- Membership check as SECURITY DEFINER to avoid RLS recursion between the two tables.
create or replace function public.is_group_member(gid uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members m
    where m.group_id = gid and m.user_id = auth.uid()
  );
$$;
grant execute on function public.is_group_member(uuid) to authenticated;

-- trip_groups policies
drop policy if exists "groups_select_member" on public.trip_groups;
create policy "groups_select_member"
  on public.trip_groups for select to authenticated
  using (owner_id = auth.uid() or public.is_group_member(id));

drop policy if exists "groups_insert_own" on public.trip_groups;
create policy "groups_insert_own"
  on public.trip_groups for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "groups_update_owner" on public.trip_groups;
create policy "groups_update_owner"
  on public.trip_groups for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "groups_delete_owner" on public.trip_groups;
create policy "groups_delete_owner"
  on public.trip_groups for delete to authenticated
  using (owner_id = auth.uid());

-- group_members policies
drop policy if exists "members_select_comember" on public.group_members;
create policy "members_select_comember"
  on public.group_members for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "members_insert_self" on public.group_members;
create policy "members_insert_self"
  on public.group_members for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "members_delete_self" on public.group_members;
create policy "members_delete_self"
  on public.group_members for delete to authenticated
  using (user_id = auth.uid());

-- Owner is auto-added as a member on group creation.
create or replace function public.add_owner_as_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.group_members (group_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists trg_add_owner_as_member on public.trip_groups;
create trigger trg_add_owner_as_member
  after insert on public.trip_groups
  for each row execute procedure public.add_owner_as_member();

-- Join a group via its invite code (bypasses the chicken-and-egg of needing
-- SELECT on a group you are not yet a member of).
create or replace function public.join_group_by_code(code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  gid uuid;
begin
  select id into gid from public.trip_groups where invite_code = code;
  if gid is null then
    raise exception 'invalid invite code';
  end if;
  insert into public.group_members (group_id, user_id, role)
  values (gid, auth.uid(), 'member')
  on conflict do nothing;
  return gid;
end;
$$;
grant execute on function public.join_group_by_code(text) to authenticated;
