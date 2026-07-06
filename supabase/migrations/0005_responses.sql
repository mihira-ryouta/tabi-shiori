-- Step 5: per-user responses to decision items.
-- 4 states: 'yes' (積極賛成) / 'ok' (消極的容認) / 'no' (反対).
-- 無回答 (silent) = no row for that (item, user).

create table if not exists public.item_responses (
  item_id uuid not null references public.decision_items (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  option_id uuid references public.item_options (id) on delete set null,
  stance text not null check (stance in ('yes', 'ok', 'no')),
  updated_at timestamptz not null default now(),
  primary key (item_id, user_id)
);

create index if not exists item_responses_item_idx
  on public.item_responses (item_id);

alter table public.item_responses enable row level security;
grant select, insert, update, delete on public.item_responses to authenticated;

-- Members of the item's group can read all responses (needed to tally).
drop policy if exists "responses_select_member" on public.item_responses;
create policy "responses_select_member"
  on public.item_responses for select to authenticated
  using (public.is_item_in_my_group(item_id));

-- Users may cast/update only their own response, within their group.
drop policy if exists "responses_insert_own" on public.item_responses;
create policy "responses_insert_own"
  on public.item_responses for insert to authenticated
  with check (user_id = auth.uid() and public.is_item_in_my_group(item_id));

drop policy if exists "responses_update_own" on public.item_responses;
create policy "responses_update_own"
  on public.item_responses for update to authenticated
  using (user_id = auth.uid() and public.is_item_in_my_group(item_id))
  with check (user_id = auth.uid() and public.is_item_in_my_group(item_id));

drop policy if exists "responses_delete_own" on public.item_responses;
create policy "responses_delete_own"
  on public.item_responses for delete to authenticated
  using (user_id = auth.uid());

create or replace function public.set_updated_at_responses()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

drop trigger if exists item_responses_set_updated_at on public.item_responses;
create trigger item_responses_set_updated_at
  before update on public.item_responses
  for each row execute procedure public.set_updated_at_responses();
