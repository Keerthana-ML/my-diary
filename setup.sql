
-- ============================================
-- MY DIARY CLOUD - INITIAL DATABASE SETUP
-- ============================================

-- 1. Diary entries
create table if not exists public.entries (
    user_id uuid default auth.uid()
        references auth.users on delete cascade,
    date text not null,
    data jsonb not null,
    updated bigint not null,
    primary key (user_id, date)
);

-- 2. User settings
create table if not exists public.settings (
    user_id uuid primary key default auth.uid()
        references auth.users on delete cascade,
    data jsonb not null,
    updated bigint not null
);

-- 3. PIN verification storage
create table if not exists public.user_pins (
    user_id uuid primary key default auth.uid()
        references auth.users on delete cascade,
    pin_hash text not null,
    pin_salt text not null,
    iterations integer not null default 100000,
    updated bigint not null
);

-- 4. Enable Row Level Security
alter table public.entries enable row level security;
alter table public.settings enable row level security;
alter table public.user_pins enable row level security;

-- 5. Policies
create policy own on public.entries
for all to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy own on public.settings
for all to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy own_pin on public.user_pins
for all to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- 6. Permissions
grant select, insert, update, delete
on public.entries, public.settings, public.user_pins
to authenticated;

-- 7. Prevent older updates from overwriting newer data
create or replace function public.keep_newer()
returns trigger
language plpgsql
as $$
begin
    if new.updated < old.updated then
        return null;
    end if;

    return new;
end;
$$;

-- 8. Update triggers
create trigger t1
before update on public.entries
for each row execute function public.keep_newer();

create trigger t2
before update on public.settings
for each row execute function public.keep_newer();

create trigger t3
before update on public.user_pins
for each row execute function public.keep_newer();

-- 9. Private photos bucket
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

-- 10. Photo access policy
create policy own_photos on storage.objects
for all to authenticated
using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = auth.uid()::text
);
