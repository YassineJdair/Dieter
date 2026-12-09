-- Pre-fill targets for Yassine and Hiba when they create or join a household,
-- so neither has to set them up. Only fills targets that are still empty.
create or replace function public.dieter_apply_preset(uid uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  select lower(trim(display_name)) into n from public.dieter_profiles where user_id = uid;
  if n like 'yassine%' then
    update public.dieter_profiles set kcal_target = coalesce(kcal_target, 2200), protein_target = coalesce(protein_target, 160),
      start_weight = coalesce(start_weight, 84), goal_weight = coalesce(goal_weight, 78) where user_id = uid;
  elsif n like 'hiba%' or n like 'heeba%' then
    update public.dieter_profiles set kcal_target = coalesce(kcal_target, 1600), protein_target = coalesce(protein_target, 110),
      start_weight = coalesce(start_weight, 67), goal_weight = coalesce(goal_weight, 57) where user_id = uid;
  end if;
end $$;
revoke execute on function public.dieter_apply_preset(uuid) from anon, authenticated, public;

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
  perform public.dieter_apply_preset((select auth.uid()));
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
  perform public.dieter_apply_preset((select auth.uid()));
  insert into public.dieter_activity(household_id, actor_id, subject_id, action, details)
    values (hid, (select auth.uid()), (select auth.uid()), 'joined', trim(p_display_name) || ' joined');
  return hid;
end $$;
