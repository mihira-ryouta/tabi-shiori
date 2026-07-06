-- Rich structured payloads for AI messages (e.g. a place info card with fees,
-- hours, what-to-bring). Rendered as a designed card instead of plain text.
alter table public.messages
  add column if not exists card jsonb;
