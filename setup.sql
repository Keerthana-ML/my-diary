create table entries(user_id uuid default auth.uid() references auth.users on delete cascade, date text, data jsonb not null, updated bigint not null, primary key(user_id,date));
create table settings(user_id uuid primary key default auth.uid() references auth.users on delete cascade, data jsonb not null, updated bigint not null);
alter table entries enable row level security;
alter table settings enable row level security;
create policy own on entries for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own on settings for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
grant select,insert,update,delete on entries,settings to authenticated;
create function keep_newer() returns trigger language plpgsql as $$ begin if new.updated<old.updated then return null; end if; return new; end $$;
create trigger t1 before update on entries for each row execute function keep_newer();
create trigger t2 before update on settings for each row execute function keep_newer();
insert into storage.buckets(id,name,public) values('photos','photos',false);
create policy own_photos on storage.objects for all to authenticated
using(bucket_id='photos' and (storage.foldername(name))[1]=auth.uid()::text)
with check(bucket_id='photos' and (storage.foldername(name))[1]=auth.uid()::text);
