-- Dieter: shared meal & weight tracker. Lives in the HS Biller project, fully isolated
-- by the dieter_ prefix and household-scoped RLS. Biller users are never granted access.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table public.dieter_households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our household',
  invite_code text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.dieter_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  household_id uuid references public.dieter_households(id) on delete set null,
  display_name text not null check (char_length(display_name) between 1 and 30),
  kcal_target int check (kcal_target between 800 and 6000),
  protein_target int check (protein_target between 20 and 400),
  start_weight numeric(5,1) check (start_weight between 30 and 300),
  goal_weight numeric(5,1) check (goal_weight between 30 and 300),
  created_at timestamptz not null default now()
);
create index on public.dieter_profiles(household_id);

create table public.dieter_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.dieter_households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  meal text not null check (meal in ('breakfast','lunch','dinner','snacks')),
  name text not null check (char_length(name) between 1 and 120),
  kcal int not null default 0 check (kcal between 0 and 5000),
  protein int not null default 0 check (protein between 0 and 400),
  created_at timestamptz not null default now()
);
create index on public.dieter_entries(household_id, user_id, day);

create table public.dieter_weights (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.dieter_households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  kg numeric(5,1) not null check (kg between 30 and 300),
  created_at timestamptz not null default now(),
  unique (user_id, day)
);
create index on public.dieter_weights(household_id, user_id, day);

create table public.dieter_activity (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.dieter_households(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  subject_id uuid references auth.users(id) on delete set null,
  action text not null,
  details text not null,
  created_at timestamptz not null default now()
);
create index on public.dieter_activity(household_id, created_at desc);

create table public.dieter_push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index on public.dieter_push_subs(user_id);

-- server-only secrets (VAPID keys, function secret). No policies => no client access.
create table public.dieter_secrets (key text primary key, value text not null);

alter table public.dieter_households enable row level security;
alter table public.dieter_profiles enable row level security;
alter table public.dieter_entries enable row level security;
alter table public.dieter_weights enable row level security;
alter table public.dieter_activity enable row level security;
alter table public.dieter_push_subs enable row level security;
alter table public.dieter_secrets enable row level security;
revoke all on public.dieter_secrets from anon, authenticated;
revoke all on public.dieter_households, public.dieter_profiles, public.dieter_entries,
  public.dieter_weights, public.dieter_activity, public.dieter_push_subs from anon;

-- helpers
create or replace function public.dieter_my_household()
returns uuid language sql stable security definer set search_path = '' as $$
  select household_id from public.dieter_profiles where user_id = (select auth.uid());
$$;

create or replace function public.dieter_in_my_household(uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.dieter_profiles p
    where p.user_id = uid and p.household_id is not null
      and p.household_id = (select household_id from public.dieter_profiles where user_id = (select auth.uid()))
  );
$$;
revoke execute on function public.dieter_my_household(), public.dieter_in_my_household(uuid) from anon, public;
grant execute on function public.dieter_my_household(), public.dieter_in_my_household(uuid) to authenticated;

-- policies
create policy hh_read on public.dieter_households for select to authenticated
  using (id = (select public.dieter_my_household()));

create policy prof_read on public.dieter_profiles for select to authenticated
  using (user_id = (select auth.uid()) or household_id = (select public.dieter_my_household()));
create policy prof_update_own on public.dieter_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke update on public.dieter_profiles from authenticated;
grant update (display_name, kcal_target, protein_target, start_weight, goal_weight) on public.dieter_profiles to authenticated;

create policy ent_read on public.dieter_entries for select to authenticated
  using (household_id = (select public.dieter_my_household()));
create policy ent_insert on public.dieter_entries for insert to authenticated
  with check (household_id = (select public.dieter_my_household())
    and created_by = (select auth.uid()) and (select public.dieter_in_my_household(user_id)));
create policy ent_update on public.dieter_entries for update to authenticated
  using (household_id = (select public.dieter_my_household()))
  with check (household_id = (select public.dieter_my_household()) and (select public.dieter_in_my_household(user_id)));
create policy ent_delete on public.dieter_entries for delete to authenticated
  using (household_id = (select public.dieter_my_household()));

create policy w_read on public.dieter_weights for select to authenticated
  using (household_id = (select public.dieter_my_household()));
create policy w_insert on public.dieter_weights for insert to authenticated
  with check (household_id = (select public.dieter_my_household())
    and created_by = (select auth.uid()) and (select public.dieter_in_my_household(user_id)));
create policy w_update on public.dieter_weights for update to authenticated
  using (household_id = (select public.dieter_my_household()))
  with check (household_id = (select public.dieter_my_household()) and (select public.dieter_in_my_household(user_id)));
create policy w_delete on public.dieter_weights for delete to authenticated
  using (household_id = (select public.dieter_my_household()));

create policy act_read on public.dieter_activity for select to authenticated
  using (household_id = (select public.dieter_my_household()));
revoke insert, update, delete on public.dieter_activity from authenticated;

create policy push_own on public.dieter_push_subs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- household RPCs
create or replace function public.dieter_create_household(p_display_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare hid uuid; code text;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.dieter_profiles where user_id = (select auth.uid()) and household_id is not null) then
    raise exception 'already in a household';
  end if;
  insert into public.dieter_households(created_by) values ((select auth.uid())) returning id, invite_code into hid, code;
  insert into public.dieter_profiles(user_id, household_id, display_name)
    values ((select auth.uid()), hid, trim(p_display_name))
    on conflict (user_id) do update set household_id = excluded.household_id, display_name = excluded.display_name;
  return code;
end $$;

create or replace function public.dieter_join_household(p_code text, p_display_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare hid uuid;
begin
  if (select auth.uid()) is null then raise exception 'not signed in'; end if;
  select id into hid from public.dieter_households where invite_code = upper(trim(p_code));
  if hid is null then raise exception 'invite code not found'; end if;
  if (select count(*) from public.dieter_profiles where household_id = hid) >= 6 then raise exception 'household is full'; end if;
  insert into public.dieter_profiles(user_id, household_id, display_name)
    values ((select auth.uid()), hid, trim(p_display_name))
    on conflict (user_id) do update set household_id = excluded.household_id, display_name = excluded.display_name;
  insert into public.dieter_activity(household_id, actor_id, subject_id, action, details)
    values (hid, (select auth.uid()), (select auth.uid()), 'joined', trim(p_display_name) || ' joined');
  return hid;
end $$;
revoke execute on function public.dieter_create_household(text), public.dieter_join_household(text, text) from anon, public;
grant execute on function public.dieter_create_household(text), public.dieter_join_household(text, text) to authenticated;

-- activity log triggers (who did what)
create or replace function public.dieter_log_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; act text; txt text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  act := case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'edited' else 'removed' end;
  txt := r.name || ' (' || r.kcal || ' kcal, ' || r.protein || ' g protein) for ' || r.meal || ' on ' || to_char(r.day, 'Dy DD Mon');
  insert into public.dieter_activity(household_id, actor_id, subject_id, action, details)
    values (r.household_id, coalesce((select auth.uid()), r.created_by), r.user_id, act || '_food', txt);
  return null;
end $$;
create trigger dieter_entries_log after insert or update or delete on public.dieter_entries
  for each row execute function public.dieter_log_entry();

create or replace function public.dieter_log_weight() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; act text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  act := case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'edited' else 'removed' end;
  insert into public.dieter_activity(household_id, actor_id, subject_id, action, details)
    values (r.household_id, coalesce((select auth.uid()), r.created_by), r.user_id, act || '_weight',
            r.kg || ' kg on ' || to_char(r.day, 'Dy DD Mon'));
  return null;
end $$;
create trigger dieter_weights_log after insert or update or delete on public.dieter_weights
  for each row execute function public.dieter_log_weight();

create or replace function public.dieter_log_targets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.household_id is not null and (new.kcal_target, new.protein_target, new.start_weight, new.goal_weight)
     is distinct from (old.kcal_target, old.protein_target, old.start_weight, old.goal_weight) then
    insert into public.dieter_activity(household_id, actor_id, subject_id, action, details)
      values (new.household_id, new.user_id, new.user_id, 'targets',
        coalesce(new.kcal_target::text, '?') || ' kcal, ' || coalesce(new.protein_target::text, '?') || ' g protein, goal '
        || coalesce(new.goal_weight::text, '?') || ' kg');
  end if;
  return null;
end $$;
create trigger dieter_profiles_log after update on public.dieter_profiles
  for each row execute function public.dieter_log_targets();

-- push: every new activity row pings the edge function, which notifies the other members
create or replace function public.dieter_push_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s text;
begin
  select value into s from public.dieter_secrets where key = 'function_secret';
  if s is null then return null; end if;
  perform net.http_post(
    url := 'https://htvshbltejojywudgrgw.supabase.co/functions/v1/dieter-push',
    body := jsonb_build_object('type', 'activity', 'id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dieter-secret', s)
  );
  return null;
end $$;
create trigger dieter_activity_push after insert on public.dieter_activity
  for each row execute function public.dieter_push_activity();

revoke execute on function public.dieter_log_entry(), public.dieter_log_weight(), public.dieter_log_targets(),
  public.dieter_push_activity() from anon, authenticated, public;

-- realtime
alter publication supabase_realtime add table public.dieter_entries, public.dieter_weights, public.dieter_activity, public.dieter_profiles;
