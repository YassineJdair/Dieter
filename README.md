# Dieter

Shared meal, weight and medication tracker for two (or more) people, built so you can keep each other accountable.

- **Today**: log breakfast, lunch, dinner and snacks for yourself or your partner, with presets from the 7-day halal meal plan, portion sizes and one-tap healthy snacks. Calorie and protein meters against each person's targets.
- **Progress**: daily weigh-in, only allowed inside each person's weigh-in window (default 06:00–10:00, Irish time) and only for today. Enforced in the database. 7-day average, progress to goal and a chart.
- **Shop**: shared weekly shopping list, seeded from the meal plan, ticked off live, showing who ticked what.
- **Meds**: daily medication reminders that repeat (+15, +30, +60, +120 min) until marked taken; your partner is alerted at +60 min. 7-day adherence strip.
- **Feed**: every add, edit and delete by either person, so nothing slips through.
- **Notifications** (Web Push): morning check-in 08:00, weigh-in window open and closing, meal reminders 13:00 and 20:00, medication reminders with a "Mark as taken" button, and alerts when your partner logs something.

## Stack

Vite + React + TypeScript, Supabase (auth, Postgres with RLS, Realtime, Edge Functions, pg_cron, pg_net), installable PWA. Hosted on Netlify.

The database lives in the **HS Biller** Supabase project, fully isolated: every object is prefixed `dieter_`, all access is scoped to your household by RLS, and biller tables stay staff-only.

## Run locally

```bash
cp .env.example .env
npm install
npm run dev
```

## Database

Migrations are in `supabase/migrations` (already applied). The edge function is `supabase/functions/dieter-push` (deployed with `verify_jwt = false`; it authenticates with a shared secret or a per-dose signed token).

Server secrets live in `public.dieter_secrets` (RLS on, no policies, so not readable by clients): `vapid_public`, `vapid_private`, `vapid_subject`, `function_secret`.

Cron jobs (UTC): `dieter-morning` 08:00, `dieter-remind-lunch` 13:00, `dieter-remind-evening` 20:00, `dieter-meds` every 5 minutes (meds + weigh-in alerts).

## Notifications on phones

- **Android / desktop Chrome**: open the site, Settings → Turn on notifications.
- **iPhone (iOS 16.4+)**: Share → Add to Home Screen, open Dieter from the home screen, then turn notifications on. iOS doesn't show the "Mark as taken" button; tapping the notification opens the Meds tab.
- A web app can't ring like an alarm or bypass silent mode, so set a phone alarm as a backup for critical doses.
