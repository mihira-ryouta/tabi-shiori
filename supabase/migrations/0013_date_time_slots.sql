-- Date coordination now records a time-of-day slot per available date, so a
-- member can say "12日の午後なら行ける". Slot 'allday' keeps the old behavior.

alter table public.date_availability
  add column if not exists slot text not null default 'allday';

-- Widen the primary key to include the slot (one row per date+slot per member).
alter table public.date_availability
  drop constraint if exists date_availability_pkey;
alter table public.date_availability
  add constraint date_availability_pkey
  primary key (group_id, user_id, date, slot);

alter table public.date_availability
  drop constraint if exists date_availability_slot_check;
alter table public.date_availability
  add constraint date_availability_slot_check
  check (slot in ('am', 'pm', 'night', 'allday'));
