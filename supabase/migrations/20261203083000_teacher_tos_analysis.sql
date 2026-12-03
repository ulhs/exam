insert into storage.buckets (id, name, public)
values ('tos-private', 'tos-private', false)
on conflict (id) do update set public = false;

drop policy if exists "Block browser access to private TOS" on storage.objects;
create policy "Block browser access to private TOS"
on storage.objects as restrictive for all
to anon, authenticated
using (bucket_id <> 'tos-private')
with check (bucket_id <> 'tos-private');
