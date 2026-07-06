-- Transportation planning: mode (train/car) + a computed plan (recommended
-- meeting station, or car pickup clusters + route).

alter table public.profiles
  add column if not exists has_car boolean not null default false;

create table if not exists public.group_transport (
  group_id uuid primary key references public.trip_groups (id) on delete cascade,
  mode text,                 -- 'train' | 'car' | null
  car_source text,           -- 'owned' | 'rental' | null
  car_owner uuid references auth.users (id) on delete set null,
  plan jsonb,                -- computed TransportPlan (station rec or pickup route)
  updated_at timestamptz not null default now()
);

alter table public.group_transport enable row level security;
grant select, insert, update, delete on public.group_transport to authenticated;
grant select, insert, update, delete on public.group_transport to service_role;

drop policy if exists "gt_select_member" on public.group_transport;
create policy "gt_select_member"
  on public.group_transport for select to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "gt_insert_member" on public.group_transport;
create policy "gt_insert_member"
  on public.group_transport for insert to authenticated
  with check (public.is_group_member(group_id));

drop policy if exists "gt_update_member" on public.group_transport;
create policy "gt_update_member"
  on public.group_transport for update to authenticated
  using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id));
