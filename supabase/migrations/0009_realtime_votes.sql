-- Broadcast vote + decision changes so in-chat polls/calendars update live.
alter publication supabase_realtime add table public.item_responses;
alter publication supabase_realtime add table public.decision_items;
