-- Track when an item was decided, so we can flag decisions that predate a
-- newly-joined member ("この決定の後に入った人がいます → 見直せます"). Plans stay
-- fixed by default; this only surfaces an optional re-decide prompt.

alter table public.decision_items
  add column if not exists decided_at timestamptz;

-- Backfill existing decided rows with "now" (conservative: no member counts as
-- having joined after, so no spurious review prompts for past decisions).
update public.decision_items
  set decided_at = now()
  where status = 'decided' and decided_at is null;

-- Keep decided_at in sync automatically across every code path that flips
-- status (vote / delegate / calendar confirm), and clear it on re-open.
create or replace function public.set_decided_at()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'decided' and (old.status is distinct from 'decided') then
    new.decided_at = now();
  elsif new.status <> 'decided' then
    new.decided_at = null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_set_decided_at on public.decision_items;
create trigger trg_set_decided_at
  before update on public.decision_items
  for each row execute procedure public.set_decided_at();
