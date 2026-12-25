// Sends Web Push notifications for Dieter.
//  - {type:"activity", id}  -> tell the other household members what someone did
//  - {type:"remind", slot}  -> nudge members who haven't logged (lunch / evening)
//  - {type:"morning"}       -> morning check-in
//  - {type:"meds"}          -> every 5 min: medication reminders (nag until taken) + weigh-in window alerts
//  - {type:"take", doses:[{med, day, token}]} -> "Mark as taken" from a notification
// Called by the database (trigger + pg_cron) with the shared x-dieter-secret header.
import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import webpush from "npm:web-push@3.6.7";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

let secrets: Record<string, string> | null = null;
async function loadSecrets() {
  if (secrets) return secrets;
  const { data, error } = await db.from("dieter_secrets").select("key,value");
  if (error) throw error;
  secrets = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
  webpush.setVapidDetails(secrets.vapid_subject, secrets.vapid_public, secrets.vapid_private);
  return secrets;
}

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

async function sendTo(userIds: string[], payload: Record<string, unknown>) {
  if (!userIds.length) return 0;
  const { data: subs } = await db.from("dieter_push_subs").select("id,user_id,endpoint,p256dh,auth").in("user_id", userIds);
  let sent = 0;
  const lost = new Set<string>();
  await Promise.all(
    (subs ?? []).map(async (s: Sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 60 * 60 * 6 },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { await db.from("dieter_push_subs").delete().eq("id", s.id); lost.add(s.user_id); }
        else console.error("push failed", code, (e as Error).message);
      }
    }),
  );
  for (const u of lost) await reportLost(u);
  return sent;
}

// A phone's subscription ended (app removed, notifications switched off, iOS reset). If that person
// now has no working device, tell the rest of the household so it doesn't go unnoticed.
async function reportLost(userId: string) {
  const { count } = await db.from("dieter_push_subs").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if ((count ?? 0) > 0) return;
  const { data: me } = await db.from("dieter_profiles").select("display_name,household_id").eq("user_id", userId).maybeSingle();
  if (!me?.household_id) return;
  const { data: others } = await db.from("dieter_profiles").select("user_id").eq("household_id", me.household_id).neq("user_id", userId);
  await sendTo((others ?? []).map((o) => o.user_id), {
    title: "Notifications stopped",
    body: `${me.display_name}'s phone stopped getting Dieter notifications, so they won't get medication reminders. Ask them to open Dieter → Settings → Turn on notifications.`,
    url: "/#meds", tag: `lost-${userId}`, requireInteraction: true,
  });
}

/** Pill pack position for a day: 1-based pack day, and whether it's a break (no pill) day. */
function packDay(m: { kind?: string; pack_active?: number | null; pack_break?: number | null; pack_start?: string | null }, day: string) {
  if (m.kind !== "pill_pack" || !m.pack_active || !m.pack_start) return null;
  const cycle = m.pack_active + (m.pack_break ?? 0);
  const diff = Math.round((Date.parse(day + "T12:00:00Z") - Date.parse(m.pack_start + "T12:00:00Z")) / 864e5);
  const idx = ((diff % cycle) + cycle) % cycle;
  return { n: idx + 1, of: cycle, isBreak: idx >= m.pack_active };
}

const VERB: Record<string, string> = {
  added_food: "logged",
  edited_food: "edited",
  removed_food: "removed",
  added_weight: "weighed in:",
  edited_weight: "changed a weigh-in:",
  removed_weight: "removed a weigh-in:",
  targets: "updated targets:",
  took_med: "took",
  weigh_window: "changed their weigh-in window to",
  joined: "",
};

async function activity(id: number) {
  const { data: a } = await db.from("dieter_activity").select("*").eq("id", id).maybeSingle();
  if (!a) return 0;
  const { data: members } = await db
    .from("dieter_profiles")
    .select("user_id,display_name")
    .eq("household_id", a.household_id);
  const name = (uid: string | null) => members?.find((m) => m.user_id === uid)?.display_name ?? "Someone";
  const actor = name(a.actor_id);
  let body: string;
  if (a.action === "joined") body = `${actor} joined Dieter`;
  else {
    const forWho = a.subject_id && a.subject_id !== a.actor_id ? ` for ${name(a.subject_id)}` : "";
    body = `${actor} ${VERB[a.action] ?? a.action} ${a.details}${forWho}`;
  }
  const others = (members ?? []).map((m) => m.user_id).filter((u) => u !== a.actor_id);
  return sendTo(others, { title: "Dieter", body, url: "/#activity", tag: `act-${a.id}` });
}

function dublinNow() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Dublin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return { day: `${g("year")}-${g("month")}-${g("day")}`, minutes: Number(g("hour")) * 60 + Number(g("minute")) };
}

async function hmac(key: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function morning() {
  const { day } = dublinNow();
  const y = new Date(day + "T12:00:00Z");
  y.setUTCDate(y.getUTCDate() - 1);
  const yday = y.toISOString().slice(0, 10);
  const { data: people } = await db.from("dieter_profiles").select("user_id,display_name,kcal_target,protein_target")
    .not("household_id", "is", null);
  const { data: ent } = await db.from("dieter_entries").select("user_id,kcal,protein").eq("day", yday);
  const { data: meds } = await db.from("dieter_meds").select("user_id,name,at_time").eq("active", true);
  let sent = 0;
  for (const p of people ?? []) {
    const mine = (ent ?? []).filter((e) => e.user_id === p.user_id);
    const k = mine.reduce((a, e) => a + e.kcal, 0), pr = mine.reduce((a, e) => a + e.protein, 0);
    const y = mine.length
      ? `Yesterday: ${k}${p.kcal_target ? "/" + p.kcal_target : ""} kcal, ${pr} g protein.`
      : "Nothing was logged yesterday, so fresh start today.";
    const m = (meds ?? []).filter((x) => x.user_id === p.user_id);
    const medTxt = m.length ? ` Meds today: ${m.map((x) => `${x.name} ${String(x.at_time).slice(0, 5)}`).join(", ")}.` : "";
    sent += await sendTo([p.user_id], {
      title: `Good morning, ${p.display_name}`,
      body: `${y} Plan today's meals.${medTxt}`,
      url: "/", tag: "morning",
    });
  }
  return sent;
}

// Medication reminders, run every 5 minutes. Overdue doses nag every 5 min for the first
// 30 min, then every 10 min up to 3 hours, until marked taken. Doses due at the same
// time for the same person are bundled into one notification. The partner is told at
// +30 and +90 minutes.
async function meds() {
  const { day, minutes } = dublinNow();
  const { data: list } = await db.from("dieter_meds").select("id,user_id,household_id,name,dose,at_time,kind,pack_active,pack_break,pack_start").eq("active", true);
  if (!list?.length) return 0;
  const { data: taken } = await db.from("dieter_med_doses").select("med_id").eq("day", day);
  const done = new Set((taken ?? []).map((t) => t.med_id));
  const s = await loadSecrets();
  const groups = new Map<string, { user: string; hh: string; at: string; late: number; meds: typeof list }>();
  for (const m of list) {
    if (done.has(m.id)) continue;
    if (packDay(m, day)?.isBreak) continue; // pill-free week: nothing to take
    const [h, mi] = String(m.at_time).split(":").map(Number);
    const late = minutes - (h * 60 + mi);
    if (late < 0 || late >= 180) continue;
    const key = `${m.user_id}|${String(m.at_time).slice(0, 5)}`;
    const g = groups.get(key) ?? { user: m.user_id, hh: m.household_id, at: String(m.at_time).slice(0, 5), late, meds: [] };
    g.meds.push(m);
    groups.set(key, g);
  }
  let sent = 0;
  for (const g of groups.values()) {
    const due = g.late < 30 || g.late % 10 < 5; // every run for 30 min, then every other run
    if (!due) continue;
    const label = g.meds.map((m) => {
      const pd = packDay(m, day);
      return `${m.name}${m.dose && m.dose !== "1" ? " " + m.dose : ""}${pd ? ` (day ${pd.n})` : ""}`;
    }).join(" + ");
    const take = await Promise.all(g.meds.map(async (m) => ({ med: m.id, day, token: await hmac(s.function_secret, `${m.id}:${day}`) })));
    const got = await sendTo([g.user], {
      title: g.late < 5 ? "Time for your medication" : `Still not taken: ${label}`,
      body: g.late < 5
        ? `Take ${label} now, then tap "Mark as taken".`
        : `Due at ${g.at} (${g.late} min ago). This keeps reminding you until it's marked taken.`,
      url: "/#meds", tag: `med-${g.user}-${g.at}`, requireInteraction: true, renotify: true, urgent: true,
      actions: [{ action: "taken", title: g.meds.length > 1 ? "Mark all as taken" : "Mark as taken" }],
      take,
    });
    sent += got;
    if (got === 0 && g.late < 5) {
      // their phone isn't signed up, so the reminder went nowhere: tell the partner now, not in 30 min
      const { data: others } = await db.from("dieter_profiles").select("user_id,display_name").eq("household_id", g.hh);
      const owner = others?.find((o) => o.user_id === g.user)?.display_name ?? "Your partner";
      sent += await sendTo((others ?? []).map((o) => o.user_id).filter((u) => u !== g.user), {
        title: "Reminder couldn't be delivered",
        body: `${owner}'s ${g.at} reminder (${label}) didn't reach them: notifications are off on their phone. Remind them in person, and ask them to turn notifications back on in Dieter → Settings.`,
        url: "/#meds", tag: `medoff-${g.user}-${g.at}`, requireInteraction: true,
      });
    }
    if ((g.late >= 30 && g.late < 35) || (g.late >= 90 && g.late < 95)) {
      const { data: others } = await db.from("dieter_profiles").select("user_id,display_name").eq("household_id", g.hh);
      const owner = others?.find((o) => o.user_id === g.user)?.display_name ?? "Your partner";
      sent += await sendTo((others ?? []).map((o) => o.user_id).filter((u) => u !== g.user), {
        title: "Medication check",
        body: `${owner} hasn't marked ${label} as taken yet (due ${g.at}, ${g.late} min ago). Maybe give them a nudge.`,
        url: "/#meds", tag: `medp-${g.user}-${g.at}`, renotify: true,
      });
    }
  }
  return sent;
}

async function weigh() {
  const { day, minutes } = dublinNow();
  const { data: people } = await db.from("dieter_profiles").select("user_id,display_name,weigh_start,weigh_end")
    .not("household_id", "is", null);
  const { data: done } = await db.from("dieter_weights").select("user_id").eq("day", day);
  const weighed = new Set((done ?? []).map((w) => w.user_id));
  const mins = (t: string) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
  let sent = 0;
  for (const p of people ?? []) {
    if (weighed.has(p.user_id)) continue;
    const start = mins(p.weigh_start), end = mins(p.weigh_end);
    const win = `${String(p.weigh_start).slice(0, 5)} to ${String(p.weigh_end).slice(0, 5)}`;
    if (minutes >= start && minutes < start + 5) {
      sent += await sendTo([p.user_id], {
        title: "Time to weigh in", url: "/#progress", tag: "weigh", requireInteraction: true,
        body: `Your weigh-in window is open (${win}). After the toilet, before eating or drinking.`,
      });
    } else if (end - start > 40 && minutes >= end - 30 && minutes < end - 25) {
      sent += await sendTo([p.user_id], {
        title: "Weigh-in closes in 30 minutes", url: "/#progress", tag: "weigh", requireInteraction: true, renotify: true,
        body: `You haven't logged today's weight yet. The window closes at ${String(p.weigh_end).slice(0, 5)}.`,
      });
    }
  }
  return sent;
}

async function takeOne(b: { med: string; day: string; token: string }) {
  const s = await loadSecrets();
  if (!b?.med || !b?.day || b.token !== (await hmac(s.function_secret, `${b.med}:${b.day}`))) return false;
  const { data: m } = await db.from("dieter_meds").select("id,user_id,household_id").eq("id", b.med).maybeSingle();
  if (!m) return false;
  const { error } = await db.from("dieter_med_doses").upsert(
    { med_id: m.id, user_id: m.user_id, household_id: m.household_id, day: b.day, taken_by: m.user_id },
    { onConflict: "med_id,day", ignoreDuplicates: true },
  );
  return !error;
}

// one dose ({med, day, token}) or several ({doses: [...]})
async function take(b: { med?: string; day?: string; token?: string; doses?: { med: string; day: string; token: string }[] }) {
  const list = Array.isArray(b?.doses) ? b.doses.slice(0, 10) : [b as { med: string; day: string; token: string }];
  const res = await Promise.all(list.map(takeOne));
  return res.length > 0 && res.every(Boolean);
}

async function remind(slot: string) {
  const { day } = dublinNow();
  const { data: people } = await db
    .from("dieter_profiles")
    .select("user_id,display_name")
    .not("household_id", "is", null);
  const { data: entries } = await db.from("dieter_entries").select("user_id,meal").eq("day", day);
  const targets = (people ?? []).filter((p) => {
    const mine = (entries ?? []).filter((e) => e.user_id === p.user_id);
    return slot === "lunch" ? mine.length === 0 : !mine.some((e) => e.meal === "dinner");
  });
  let sent = 0;
  for (const p of targets) {
    const body =
      slot === "lunch"
        ? `Nothing logged yet today, ${p.display_name}. Add breakfast and lunch while you remember.`
        : `Don't forget to log dinner, ${p.display_name}. Keep the streak going.`;
    sent += await sendTo([p.user_id], { title: "Dieter reminder", body, url: "/", tag: `remind-${slot}` });
  }
  return sent;
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  try {
    const s = await loadSecrets();
    const body = await req.json();
    // "Mark as taken" from a notification: authorised by a per-dose signed token, not the shared secret
    if (body.type === "take") {
      const ok = await take(body);
      return Response.json({ ok }, { status: ok ? 200 : 403, headers: CORS });
    }
    if (req.headers.get("x-dieter-secret") !== s.function_secret) return new Response("forbidden", { status: 403 });
    const sent =
      body.type === "activity" ? await activity(Number(body.id))
      : body.type === "remind" ? await remind(String(body.slot))
      : body.type === "morning" ? await morning()
      : body.type === "meds" ? (await meds()) + (await weigh())
      : 0;
    return Response.json({ ok: true, sent });
  } catch (e) {
    console.error(e);
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
});
