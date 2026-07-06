-- Chat photo attachments: a member can attach a photo to a message; しおりAI
-- tries to identify a specific real place from it (see src/lib/identify.ts).

alter table public.messages
  add column if not exists image_url text;

-- Public bucket (same trade-off as the existing 'avatars' bucket: simplicity
-- over per-object access control); writes are restricted to group members and
-- must be filed under that group's own folder.
insert into storage.buckets (id, name, public)
values ('chat-images', 'chat-images', true)
on conflict (id) do nothing;

drop policy if exists "chat_images_public_read" on storage.objects;
create policy "chat_images_public_read"
  on storage.objects for select
  using (bucket_id = 'chat-images');

drop policy if exists "chat_images_insert_member" on storage.objects;
create policy "chat_images_insert_member"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chat-images'
    and public.is_group_member(((storage.foldername(name))[1])::uuid)
  );
