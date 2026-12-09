-- Shared shopping list, medication reminders and dose log, morning check-in + meds cron.
create table public.dieter_shopping (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.dieter_households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  category text not null default 'Other' check (char_length(category) between 1 and 30),
  checked boolean not null default false,
  checked_by uuid references auth.users(id) on delete set null,
  added_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.dieter_shopping(household_id);

create table public.dieter_meds (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.dieter_households(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  dose text not null default '' check (char_length(dose) <= 40),
  at_time time not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.dieter_meds(household_id);

create table public.dieter_med_doses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.dieter_households(id) on delete cascade,
  med_id uuid not null references public.dieter_meds(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  taken_at timestamptz not null default now(),
  taken_by uuid references auth.users(id) on delete set null,
  unique (med_id, day)
);
create index on public.dieter_med_doses(household_id, day);

alter table public.dieter_shopping enable row level security;
alter table public.dieter_meds enable row level security;
alter table public.dieter_med_doses enable row level security;
revoke all on public.dieter_shopping, public.dieter_meds, public.dieter_med_doses from anon;

create policy shop_all on public.dieter_shopping for all to authenticated
  using (household_id = (select public.dieter_my_household()))
  with check (household_id = (select public.dieter_my_household()));

create policy meds_read on public.dieter_meds for select to authenticated
  using (household_id = (select public.dieter_my_household()));
create policy meds_own_ins on public.dieter_meds for insert to authenticated
  with check (user_id = (select auth.uid()) and household_id = (select public.dieter_my_household()));
create policy meds_own_upd on public.dieter_meds for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and household_id = (select public.dieter_my_household()));
create policy meds_own_del on public.dieter_meds for delete to authenticated
  using (user_id = (select auth.uid()));

create policy dose_read on public.dieter_med_doses for select to authenticated
  using (household_id = (select public.dieter_my_household()));
create policy dose_ins on public.dieter_med_doses for insert to authenticated
  with check (user_id = (select auth.uid()) and household_id = (select public.dieter_my_household())
    and exists (select 1 from public.dieter_meds m where m.id = med_id and m.user_id = (select auth.uid())));
create policy dose_del on public.dieter_med_doses for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.dieter_log_dose() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  if tg_op = 'INSERT' then
    select name, dose into m from public.dieter_meds where id = new.med_id;
    insert into public.dieter_activity(household_id, actor_id, subject_id, action, details)
      values (new.household_id, coalesce(new.taken_by, new.user_id), new.user_id, 'took_med',
              trim(m.name || ' ' || m.dose) || ' at ' || to_char(new.taken_at at time zone 'Europe/Dublin', 'HH24:MI'));
  end if;
  return null;
end $$;
create trigger dieter_doses_log after insert on public.dieter_med_doses
  for each row execute function public.dieter_log_dose();
revoke execute on function public.dieter_log_dose() from anon, authenticated, public;

alter publication supabase_realtime add table public.dieter_shopping, public.dieter_meds, public.dieter_med_doses;

select cron.schedule('dieter-morning', '0 8 * * *', $$
  select net.http_post(url := 'https://htvshbltejojywudgrgw.supabase.co/functions/v1/dieter-push',
    body := '{"type":"morning"}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-dieter-secret',(select value from public.dieter_secrets where key='function_secret')));
$$);
select cron.schedule('dieter-meds', '*/5 * * * *', $$
  select net.http_post(url := 'https://htvshbltejojywudgrgw.supabase.co/functions/v1/dieter-push',
    body := '{"type":"meds"}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-dieter-secret',(select value from public.dieter_secrets where key='function_secret')));
$$);
