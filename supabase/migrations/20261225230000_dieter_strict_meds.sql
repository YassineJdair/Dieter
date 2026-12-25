-- Stricter medication tracking:
--  * pill packs (contraceptive): pack length, break days and pack start, so each day has a pack-day number
--  * doses can only be ticked for today (Irish time) from the app, so missed days stay missed
--  * household members can see whether each other's phones get notifications (counts only)
alter table public.dieter_meds
  add column kind text not null default 'regular' check (kind in ('regular', 'pill_pack')),
  add column pack_active int check (pack_active between 1 and 90),
  add column pack_break int not null default 0 check (pack_break between 0 and 14),
  add column pack_start date;

create or replace function public.dieter_check_dose_day() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return new; end if; -- server (notification "Mark as taken")
  if new.day <> (now() at time zone 'Europe/Dublin')::date then
    raise exception 'Doses can only be ticked off for today';
  end if;
  return new;
end $$;
create trigger dieter_doses_today before insert or update on public.dieter_med_doses
  for each row execute function public.dieter_check_dose_day();
revoke execute on function public.dieter_check_dose_day() from anon, authenticated, public;

create or replace function public.dieter_push_status()
returns table (user_id uuid, devices int) language sql stable security definer set search_path = '' as $$
  select p.user_id, (select count(*)::int from public.dieter_push_subs s where s.user_id = p.user_id)
  from public.dieter_profiles p
  where p.household_id is not null
    and p.household_id = (select household_id from public.dieter_profiles where user_id = (select auth.uid()));
$$;
revoke execute on function public.dieter_push_status() from anon, public;
grant execute on function public.dieter_push_status() to authenticated;
