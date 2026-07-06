-- Step 3: free-form group chat messages.

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.trip_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  content text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists messages_group_created_idx
  on public.messages (group_id, created_at);

alter table public.messages enable row level security;
grant select, insert on public.messages to authenticated;

-- Members can read messages in groups they belong to.
drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member"
  on public.messages for select to authenticated
  using (public.is_group_member(group_id));

-- Members can post as themselves in their own groups.
drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member"
  on public.messages for insert to authenticated
  with check (user_id = auth.uid() and public.is_group_member(group_id));

-- Broadcast inserts/updates to subscribed clients (Supabase Realtime).
alter publication supabase_realtime add table public.messages;
