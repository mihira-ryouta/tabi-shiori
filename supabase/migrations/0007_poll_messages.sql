-- In-chat polls: a message can carry a decision item to render as a poll.
alter table public.messages
  add column if not exists poll_item_id uuid
    references public.decision_items (id) on delete set null;
