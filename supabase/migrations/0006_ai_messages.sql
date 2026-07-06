-- Step: let the facilitator AI participate in chat as a sender.
-- AI messages have user_id = null and is_ai = true. They are inserted
-- server-side with the service role (bypassing RLS); members read them via
-- the existing group-member SELECT policy.

alter table public.messages
  add column if not exists is_ai boolean not null default false;

-- AI messages have no auth user.
alter table public.messages
  alter column user_id drop not null;

-- The facilitator AI posts via the service role (bypasses RLS) — it still
-- needs table-level privileges.
grant select, insert, update, delete on public.messages to service_role;
