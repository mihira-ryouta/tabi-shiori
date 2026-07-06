-- Personal preference: does this member want to leave early or take it slow?
-- Used later to bias suggested meeting times toward the group's preferences.

alter table public.profiles
  add column if not exists departure_pref text;

alter table public.profiles
  drop constraint if exists profiles_departure_pref_check;
alter table public.profiles
  add constraint profiles_departure_pref_check
  check (departure_pref is null or departure_pref in ('early', 'late'));
