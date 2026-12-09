-- Reminder pushes (times are UTC: 13:00 and 20:00, i.e. Irish time in winter).
-- Requires rows in public.dieter_secrets: vapid_public, vapid_private, vapid_subject, function_secret
select cron.schedule('dieter-remind-lunch', '0 13 * * *', $$
  select net.http_post(url := 'https://htvshbltejojywudgrgw.supabase.co/functions/v1/dieter-push',
    body := '{"type":"remind","slot":"lunch"}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-dieter-secret',(select value from public.dieter_secrets where key='function_secret')));
$$);
select cron.schedule('dieter-remind-evening', '0 20 * * *', $$
  select net.http_post(url := 'https://htvshbltejojywudgrgw.supabase.co/functions/v1/dieter-push',
    body := '{"type":"remind","slot":"evening"}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-dieter-secret',(select value from public.dieter_secrets where key='function_secret')));
$$);
