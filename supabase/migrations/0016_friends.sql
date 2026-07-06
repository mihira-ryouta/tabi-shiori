-- Step 16: friendships + invite friends to a group by name.

create table if not exists public.friendships (
  user_id uuid not null references auth.users (id) on delete cascade,
  friend_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id)
);

alter table public.friendships enable row level security;

grant select, insert, delete on public.friendships to authenticated;

-- A user sees only their own friendship rows.
drop policy if exists "friendships_select_own" on public.friendships;
create policy "friendships_select_own"
  on public.friendships for select to authenticated
  using (user_id = auth.uid());

-- Inserts happen via add_friend() (SECURITY DEFINER); keep the direct path strict.
drop policy if exists "friendships_insert_own" on public.friendships;
create policy "friendships_insert_own"
  on public.friendships for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "friendships_delete_own" on public.friendships;
create policy "friendships_delete_own"
  on public.friendships for delete to authenticated
  using (user_id = auth.uid());

-- Add a friend: insert both directions so friendship is mutual.
create or replace function public.add_friend(friend uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if friend is null or friend = auth.uid() then
    return;
  end if;
  insert into public.friendships (user_id, friend_id)
  values (auth.uid(), friend), (friend, auth.uid())
  on conflict do nothing;
end;
$$;
grant execute on function public.add_friend(uuid) to authenticated;

-- Add a friend to a group: only if the caller is a group member AND is friends
-- with the target. Otherwise no-op.
create or replace function public.add_member_by_friend(gid uuid, friend uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_group_member(gid) then
    return;
  end if;
  if not exists (
    select 1 from public.friendships f
    where f.user_id = auth.uid() and f.friend_id = friend
  ) then
    return;
  end if;
  insert into public.group_members (group_id, user_id, role)
  values (gid, friend, 'member')
  on conflict do nothing;
end;
$$;
grant execute on function public.add_member_by_friend(uuid, uuid) to authenticated;
