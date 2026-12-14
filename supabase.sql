-- Apply as the project owner in one migration. Keep ritm_private out of
-- the exposed schemas and provision the single owner separately, in private.
create schema if not exists ritm_private;
revoke all on schema ritm_private from public, anon, authenticated;
grant usage on schema ritm_private to authenticated;

create table if not exists ritm_private.owner (
  singleton boolean primary key default true check (singleton),
  email text not null check (email <> '' and email = lower(btrim(email)))
);
alter table ritm_private.owner enable row level security;
revoke all on ritm_private.owner from public, anon, authenticated;

-- Check the live Auth record, never the editable user_metadata or an
-- email supplied by the caller. An empty owner table denies everyone.
create or replace function ritm_private.is_owner()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users as u
    join ritm_private.owner as o on o.email = lower(u.email)
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and u.is_anonymous is false
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
  )
$$;
revoke all on function ritm_private.is_owner() from public, anon, authenticated;
grant execute on function ritm_private.is_owner() to authenticated;

-- This RPC distinguishes an empty diary from an account without access.
create or replace function public.ritm_can_sync()
returns boolean language sql stable security invoker set search_path = ''
as $$ select ritm_private.is_owner() $$;
revoke all on function public.ritm_can_sync() from public, anon, authenticated;
grant execute on function public.ritm_can_sync() to authenticated;

create table if not exists public.ritm_diary (
  user_id uuid primary key default auth.uid() references auth.users(id),
  revision integer not null default 1 check (revision > 0),
  data jsonb not null check (
    jsonb_typeof(data) = 'object'
    and data ?& array['sessions', 'archive', 'weights', 'walks']
    and (data - array['sessions', 'archive', 'weights', 'walks']) = '{}'::jsonb
    and jsonb_typeof(data->'sessions') = 'array'
    and jsonb_typeof(data->'archive') = 'array'
    and jsonb_typeof(data->'weights') = 'array'
    and jsonb_typeof(data->'walks') = 'array'
  ),
  updated_at timestamptz not null default statement_timestamp()
);
create table if not exists public.ritm_plan (
  user_id uuid primary key default auth.uid() references auth.users(id),
  revision integer not null default 1 check (revision > 0),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default statement_timestamp()
);

alter table public.ritm_diary enable row level security;
alter table public.ritm_plan enable row level security;
revoke all on public.ritm_diary, public.ritm_plan from public, anon, authenticated;
grant select on public.ritm_diary, public.ritm_plan to authenticated;
grant insert (user_id, revision, data), update (revision, data)
  on public.ritm_diary to authenticated;

drop policy if exists ritm_diary_read on public.ritm_diary;
create policy ritm_diary_read on public.ritm_diary for select to authenticated
  using (user_id = (select auth.uid()) and (select ritm_private.is_owner()));
drop policy if exists ritm_diary_insert on public.ritm_diary;
create policy ritm_diary_insert on public.ritm_diary for insert to authenticated
  with check (revision = 1 and user_id = (select auth.uid()) and (select ritm_private.is_owner()));
drop policy if exists ritm_diary_update on public.ritm_diary;
create policy ritm_diary_update on public.ritm_diary for update to authenticated
  using (user_id = (select auth.uid()) and (select ritm_private.is_owner()))
  with check (user_id = (select auth.uid()) and (select ritm_private.is_owner()));
drop policy if exists ritm_plan_read on public.ritm_plan;
create policy ritm_plan_read on public.ritm_plan for select to authenticated
  using (user_id = (select auth.uid()) and (select ritm_private.is_owner()));

-- Clients PATCH with both user_id and the last read revision as filters.
-- An empty update result means the client must read and merge again.
create or replace function ritm_private.advance_revision()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.revision is distinct from old.revision + 1 then
    raise exception 'ritm_revision_conflict' using errcode = 'PT409';
  end if;
  new.updated_at := statement_timestamp();
  return new;
end;
$$;
revoke all on function ritm_private.advance_revision() from public, anon, authenticated;
create or replace trigger ritm_diary_advance before update on public.ritm_diary
  for each row execute function ritm_private.advance_revision();
create or replace trigger ritm_plan_advance before update on public.ritm_plan
  for each row execute function ritm_private.advance_revision();

notify pgrst, 'reload schema';
