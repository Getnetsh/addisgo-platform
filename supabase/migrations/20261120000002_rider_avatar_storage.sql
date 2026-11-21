-- Rider avatars are private. The API service key performs uploads and returns
-- short-lived signed links only to the authenticated account holder.
alter table public.profiles add column if not exists avatar_path text;

insert into storage.buckets (id, name, public)
values ('rider-avatars', 'rider-avatars', false)
on conflict (id) do update set public = false;
