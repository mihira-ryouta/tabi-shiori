-- Step 4: the decision graph — items the group must decide + candidate options.

create table if not exists public.decision_items (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.trip_groups (id) on delete cascade,
  type text not null,          -- 'place' | 'date' | 'budget' | 'transport' | 'other'
  title text not null,
  status text not null default 'proposed', -- 'proposed' | 'deciding' | 'decided'
  deadline timestamptz,
  depends_on uuid[] not null default '{}',
  chosen_option_id uuid,       -- set when decided
  source text not null default 'heuristic', -- 'heuristic' | 'llm' | 'manual'
  created_at timestamptz not null default now(),
  unique (group_id, type, title) -- idempotent extraction
);

create table if not exists public.item_options (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.decision_items (id) on delete cascade,
  label text not null,
  meta jsonb not null default '{}', -- { price, duration_min, lat, lng, ... }
  created_at timestamptz not null default now(),
  unique (item_id, label)
);

create index if not exists decision_items_group_idx
  on public.decision_items (group_id);
create index if not exists item_options_item_idx
  on public.item_options (item_id);

alter table public.decision_items enable row level security;
alter table public.item_options enable row level security;
grant select, insert, update, delete on public.decision_items to authenticated;
grant select, insert, update, delete on public.item_options to authenticated;

-- SECURITY DEFINER helper: is this item in a group I belong to?
create or replace function public.is_item_in_my_group(iid uuid)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.decision_items d
    where d.id = iid and public.is_group_member(d.group_id)
  );
$$;
grant execute on function public.is_item_in_my_group(uuid) to authenticated;

-- decision_items policies (any member of the group can read/curate).
drop policy if exists "items_select_member" on public.decision_items;
create policy "items_select_member"
  on public.decision_items for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "items_insert_member" on public.decision_items;
create policy "items_insert_member"
  on public.decision_items for insert to authenticated
  with check (public.is_group_member(group_id));

drop policy if exists "items_update_member" on public.decision_items;
create policy "items_update_member"
  on public.decision_items for update to authenticated
  using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id));

drop policy if exists "items_delete_member" on public.decision_items;
create policy "items_delete_member"
  on public.decision_items for delete to authenticated
  using (public.is_group_member(group_id));

-- item_options policies (scoped through the parent item's group).
drop policy if exists "options_select_member" on public.item_options;
create policy "options_select_member"
  on public.item_options for select to authenticated
  using (public.is_item_in_my_group(item_id));

drop policy if exists "options_insert_member" on public.item_options;
create policy "options_insert_member"
  on public.item_options for insert to authenticated
  with check (public.is_item_in_my_group(item_id));

drop policy if exists "options_update_member" on public.item_options;
create policy "options_update_member"
  on public.item_options for update to authenticated
  using (public.is_item_in_my_group(item_id))
  with check (public.is_item_in_my_group(item_id));

drop policy if exists "options_delete_member" on public.item_options;
create policy "options_delete_member"
  on public.item_options for delete to authenticated
  using (public.is_item_in_my_group(item_id));
