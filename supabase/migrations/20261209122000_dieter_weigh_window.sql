-- Daily weigh-in window per person. Weights can only be saved for today (Irish time),
-- inside that person's window. Enforced in the database so the rule can't be bypassed.
alter table public.dieter_profiles
  add column weigh_start time not null default '06:00',
  add column weigh_end time not null default '10:00',
  add constraint dieter_weigh_window_order check (weigh_start < weigh_end);
grant update (weigh_start, weigh_end) on public.dieter_profiles to authenticated;

create or replace function public.dieter_check_weigh_window() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p record; now_local timestamp := (now() at time zone 'Europe/Dublin');
begin
  if (select auth.uid()) is null then return new; end if; -- server-side jobs
  select weigh_start, weigh_end, display_name into p from public.dieter_profiles where user_id = new.user_id;
  if new.day <> now_local::date then
    raise exception 'Weigh-ins can only be saved for today';
  end if;
  if now_local::time < p.weigh_start or now_local::time > p.weigh_end then
    raise exception 'Weigh-in window for % is % to %', p.display_name,
      to_char(p.weigh_start, 'HH24:MI'), to_char(p.weigh_end, 'HH24:MI');
  end if;
  return new;
end $$;
create trigger dieter_weights_window before insert or update on public.dieter_weights
  for each row execute function public.dieter_check_weigh_window();
revoke execute on function public.dieter_check_weigh_window() from anon, authenticated, public;

-- log weigh-window changes in the activity feed too (accountability)
create or replace function public.dieter_log_targets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.household_id is null then return null; end if;
  if (new.kcal_target, new.protein_target, new.start_weight, new.goal_weight)
     is distinct from (old.kcal_target, old.protein_target, old.start_weight, old.goal_weight) then
    insert into public.dieter_activity(household_id, actor_id, subject_id, action, details)
      values (new.household_id, new.user_id, new.user_id, 'targets',
        coalesce(new.kcal_target::text, '?') || ' kcal, ' || coalesce(new.protein_target::text, '?') || ' g protein, goal '
        || coalesce(new.goal_weight::text, '?') || ' kg');
  end if;
  if (new.weigh_start, new.weigh_end) is distinct from (old.weigh_start, old.weigh_end) then
    insert into public.dieter_activity(household_id, actor_id, subject_id, action, details)
      values (new.household_id, new.user_id, new.user_id, 'weigh_window',
        to_char(new.weigh_start, 'HH24:MI') || ' to ' || to_char(new.weigh_end, 'HH24:MI'));
  end if;
  return null;
end $$;
