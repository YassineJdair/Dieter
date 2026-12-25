import { useCallback, useEffect, useState } from "react";
import { supabase, errMsg, ymd, parseDay, today, type Med, type Dose } from "./supabase";
import { pushState, enablePush, isIOS, isStandalone, type PushState } from "./push";
import type { Ctx } from "./views";

const shift = (d: string, n: number) => { const x = parseDay(d); x.setDate(x.getDate() + n); return ymd(x); };
const hm = (iso: string) => new Date(iso).toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit" });
const nowMins = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const LATE_AFTER = 60;
const dur = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`); // minutes after the set time that a dose counts as late

/** Pill pack position for a day (1-based), or null for a regular medication. */
export function packDay(m: Med, day: string) {
  if (m.kind !== "pill_pack" || !m.pack_active || !m.pack_start) return null;
  const cycle = m.pack_active + (m.pack_break ?? 0);
  const diff = Math.round((parseDay(day).getTime() - parseDay(m.pack_start).getTime()) / 864e5);
  const idx = ((diff % cycle) + cycle) % cycle;
  return { n: idx + 1, of: cycle, isBreak: idx >= m.pack_active, packStart: shift(day, -idx) };
}

/** Is a dose expected on this day? (break days of a pill pack, and days before it was added, are not) */
function expected(m: Med, day: string) {
  if (m.created_at && day < ymd(new Date(m.created_at))) return false;
  return !packDay(m, day)?.isBreak;
}

function useMeds() {
  const [meds, setMeds] = useState<Med[]>([]);
  const [doses, setDoses] = useState<Dose[]>([]);
  const [pushBy, setPushBy] = useState<Record<string, number>>({});
  const load = useCallback(async () => {
    const [{ data: m }, { data: d }, { data: p }] = await Promise.all([
      supabase.from("dieter_meds").select("*").order("at_time"),
      supabase.from("dieter_med_doses").select("*").gte("day", shift(today(), -60)),
      supabase.rpc("dieter_push_status"),
    ]);
    setMeds((m ?? []) as Med[]); setDoses((d ?? []) as Dose[]);
    setPushBy(Object.fromEntries(((p ?? []) as { user_id: string; devices: number }[]).map((r) => [r.user_id, r.devices])));
  }, []);
  useEffect(() => {
    load();
    const ch = supabase.channel("meds-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "dieter_meds" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "dieter_med_doses" }, load)
      .subscribe();
    const vis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", vis);
    const t = setInterval(load, 60000); // statuses like "late" change with the clock
    return () => { supabase.removeChannel(ch); document.removeEventListener("visibilitychange", vis); clearInterval(t); };
  }, [load]);
  return { meds, doses, pushBy, load };
}

/* ---------- notification warning ---------- */
export function PushBanner({ compact }: { compact?: boolean }) {
  const [st, setSt] = useState<PushState | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { pushState().then(setSt); }, []);
  if (!st || st === "on") return null;
  const turnOn = async () => { setErr(""); try { setSt(await enablePush()); } catch (e) { setErr(errMsg(e)); } };
  return (
    <div className="alert" role="alert">
      <b>Notifications are off on this phone.</b>{" "}
      {st === "ios" || (isIOS() && !isStandalone())
        ? "You won't get medication reminders. Open Dieter from your Home Screen (Share → Add to Home Screen), then turn them on."
        : st === "denied"
          ? "They're blocked. Turn them on for this site in your phone's settings, then reopen Dieter."
          : st === "unsupported"
            ? "This browser can't receive reminders. Use Chrome or add Dieter to your Home Screen."
            : compact ? "You won't get medication reminders." : "You won't get medication reminders until you turn them back on."}
      {st === "off" && <button className="pri" onClick={turnOn}>Turn on now</button>}
      {err && <div className="small">{err}</div>}
    </div>
  );
}

/* ---------- Today tab banner: doses due or overdue right now ---------- */
export function MedsDueBanner({ uid, householdId }: { uid: string; householdId: string | null }) {
  const { meds, doses, load } = useMeds();
  const d = today(), now = nowMins();
  const due = meds.filter((m) => m.user_id === uid && m.active && expected(m, d) && mins(m.at_time) <= now
    && !doses.some((x) => x.med_id === m.id && x.day === d));
  if (!due.length) return null;
  const take = async (m: Med) => {
    await supabase.from("dieter_med_doses").insert({ household_id: householdId, med_id: m.id, user_id: uid, day: d, taken_by: uid });
    load();
  };
  return (
    <section className="card duecard" role="alert">
      <h2>Medication due</h2>
      <ul className="due">
        {due.map((m) => {
          const late = now - mins(m.at_time), pd = packDay(m, d);
          return (
            <li key={m.id}>
              <div><b>{m.name}</b>{pd && <span className="mut"> · pack day {pd.n}</span>}
                <div className="small">{m.at_time.slice(0, 5)} · {late < 5 ? "due now" : `${dur(late)} late`}</div></div>
              <button className="pri" onClick={() => take(m)}>Taken</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- Meds tab ---------- */
export function MedsView(ctx: Ctx) {
  const { uid, me, members } = ctx;
  const { meds, doses, pushBy, load } = useMeds();
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState("");
  const [packFor, setPackFor] = useState<string | null>(null);
  const run = async (p: PromiseLike<{ error: unknown }>) => { const { error } = await p; if (error) setErr(errMsg(error)); else { setErr(""); load(); } };
  const d = today(), now = nowMins();
  const days14 = Array.from({ length: 14 }, (_, i) => shift(d, i - 13));
  const doseFor = (m: Med, day: string) => doses.find((x) => x.med_id === m.id && x.day === day);

  const take = (m: Med) => run(supabase.from("dieter_med_doses").insert({ household_id: me.household_id, med_id: m.id, user_id: uid, day: d, taken_by: uid }));
  const undo = (x: Dose) => run(supabase.from("dieter_med_doses").delete().eq("id", x.id));

  function status(m: Med) {
    const x = doseFor(m, d), pd = packDay(m, d);
    if (pd?.isBreak) return { cls: "brk", text: `Break day ${pd.n - (m.pack_active ?? 0)} of ${m.pack_break}: no pill today` };
    if (x) {
      const lateBy = mins(hm(x.taken_at)) - mins(m.at_time);
      return { cls: lateBy > LATE_AFTER ? "late" : "ok", text: `Taken at ${hm(x.taken_at)}${lateBy > LATE_AFTER ? ` (${dur(lateBy)} late)` : ""}` };
    }
    const diff = now - mins(m.at_time);
    if (diff < 0) return { cls: "up", text: `Due at ${m.at_time.slice(0, 5)}` };
    return { cls: "miss", text: diff < 5 ? "Due now" : `Not taken · ${dur(diff)} late` };
  }
  function stats(m: Med) {
    let missed = 0, streak = 0, counting = true;
    for (let i = days14.length - 1; i >= 0; i--) {
      const day = days14[i];
      if (!expected(m, day)) continue;
      const took = !!doseFor(m, day);
      if (day === d && !took) continue; // today isn't missed until it's over
      if (!took) missed++;
      if (counting) { if (took) streak++; else counting = false; }
    }
    return { missed, streak };
  }

  return (
    <>
      <PushBanner />
      {members.map((p) => {
        const isMe = p.user_id === uid;
        const list = meds.filter((m) => m.user_id === p.user_id && m.active);
        const paused = meds.filter((m) => m.user_id === p.user_id && !m.active);
        if (!isMe && !list.length) return null;
        const devices = pushBy[p.user_id];
        return (
          <div key={p.user_id}>
            <section className="card">
              <div className="mh"><h2>{isMe ? "Today's doses" : `${p.display_name}'s doses today`}</h2></div>
              {!isMe && devices === 0 && (
                <p className="alert small"><b>{p.display_name}'s phone isn't getting notifications</b>, so reminders won't reach them. Ask them to open Dieter → Settings → Turn on notifications.</p>
              )}
              {!list.length && <p className="mut small">No medication added yet. Add one below.</p>}
              <ul className="today-doses">
                {list.map((m) => {
                  const st = status(m), x = doseFor(m, d);
                  const recent = x && Date.now() - new Date(x.taken_at).getTime() < 15 * 60000;
                  return (
                    <li key={m.id} className={"td " + st.cls}>
                      <div className="tdh">
                        <div><b>{m.name}</b>{m.dose && m.dose !== "1" && <span className="mut"> {m.dose}</span>}
                          <div className="small">{st.text}</div></div>
                        {isMe && st.cls !== "brk" && !x && <button className="pri big" onClick={() => take(m)}>I've taken it</button>}
                        {isMe && x && recent && <button onClick={() => undo(x)}>Undo</button>}
                        {(st.cls === "ok" || st.cls === "late") && !recent && <span className="tick" aria-hidden="true">✓</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {isMe && <p className="mut small">Doses can only be ticked off on the day, so missed days stay visible. Reminders repeat every 5–10 minutes until you tick it.</p>}
            </section>

            {list.filter((m) => m.kind === "pill_pack" && m.pack_active && m.pack_start).map((m) => (
              <PillPack key={m.id} m={m} doses={doses} owner={isMe ? "" : `${p.display_name}'s `} />
            ))}

            <section className="card">
              <h3>{isMe ? "Your last 14 days" : `${p.display_name}'s last 14 days`}</h3>
              <ul className="hist">
                {list.map((m) => {
                  const s = stats(m);
                  return (
                    <li key={m.id}>
                      <div className="mh"><b>{m.name}</b><span className={"small " + (s.missed ? "bad" : "good")}>{s.missed ? `${s.missed} missed` : "None missed"} · {s.streak}-day streak</span></div>
                      <div className="strip">
                        {days14.map((day) => {
                          const took = doseFor(m, day), exp = expected(m, day);
                          const cls = took ? "y" : !exp ? "z" : day === d ? "t" : "n";
                          return <span key={day} className={cls} title={`${day}${took ? " taken " + hm(took.taken_at) : !exp ? " no dose" : day === d ? " today" : " missed"}`}>{parseDay(day).getDate()}</span>;
                        })}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="legend small"><span className="y" /> taken <span className="n" /> missed <span className="z" /> no dose (break or not started)</p>
            </section>

            {isMe && (
              <section className="card">
                <h3>Manage medication</h3>
                <ul className="manage">
                  {[...list, ...paused].map((m) => (
                    <li key={m.id} className={m.active ? "" : "paused"}>
                      <div className="mh"><div><b>{m.name}</b> <span className="mut small">daily at {m.at_time.slice(0, 5)}{m.kind === "pill_pack" && m.pack_active ? ` · ${m.pack_active}${m.pack_break ? "+" + m.pack_break : ""} pill pack` : ""}{m.active ? "" : " · paused"}</span></div></div>
                      <div className="row wrap">
                        <button className="chip" onClick={() => setPackFor(packFor === m.id ? null : m.id)}>{m.kind === "pill_pack" ? "Pill pack settings" : "It's a pill pack"}</button>
                        <button className="chip" onClick={() => run(supabase.from("dieter_meds").update({ active: !m.active }).eq("id", m.id))}>{m.active ? "Pause" : "Resume"}</button>
                        {confirmDel === m.id
                          ? <button className="chip danger" onClick={() => { setConfirmDel(""); run(supabase.from("dieter_meds").delete().eq("id", m.id)); }}>Tap again to delete</button>
                          : <button className="chip" onClick={() => setConfirmDel(m.id)}>Delete</button>}
                      </div>
                      {packFor === m.id && <PackForm m={m} onDone={() => { setPackFor(null); load(); }} />}
                    </li>
                  ))}
                </ul>
                <AddMed householdId={me.household_id} onAdded={load} />
              </section>
            )}
          </div>
        );
      })}
      {err && <p className="note err">{err}</p>}
      <section className="card">
        <h3>How reminders work</h3>
        <ul className="bul">
          <li>An alert at the set time, then every 5 minutes for 30 minutes, then every 10 minutes for up to 3 hours, until it's ticked. Doses due at the same time come as one alert.</li>
          <li>Your partner is told at +30 and +90 minutes, and straight away if your phone has stopped getting notifications.</li>
          <li>On Android and computers the alert stays on screen until you act on it. iPhone doesn't allow that, so it repeats instead.</li>
          <li>Pill packs: no reminders on break days, and each reminder shows the pack day.</li>
          <li>A web app can't ring through silent mode. For the most important dose, also set an alarm in your phone's Clock app.</li>
        </ul>
      </section>
    </>
  );
}

function PillPack({ m, doses, owner }: { m: Med; doses: Dose[]; owner: string }) {
  const d = today();
  const pd = packDay(m, d)!;
  const cells = Array.from({ length: pd.of }, (_, i) => {
    const day = shift(pd.packStart, i);
    const isBreak = i >= (m.pack_active ?? 0);
    const took = doses.find((x) => x.med_id === m.id && x.day === day);
    const before = !!m.created_at && day < ymd(new Date(m.created_at));
    const cls = isBreak ? "brk" : took ? "y" : day > d ? "f" : day === d ? "t" : before ? "z" : "n";
    return { i, day, cls, took };
  });
  const missed = cells.filter((c) => c.cls === "n").length;
  return (
    <section className="card">
      <div className="mh"><h3>{owner}Pill pack: {m.name}</h3><span className="small mut">{pd.isBreak ? `Break day ${pd.n - (m.pack_active ?? 0)} of ${m.pack_break}` : `Day ${pd.n} of ${m.pack_active}`}</span></div>
      <p className={"small " + (missed ? "bad" : "good")}>{missed ? `${missed} missed this pack` : "Nothing missed this pack"}</p>
      <div className="pack">
        {cells.map((c) => (
          <div key={c.i} className={"pc " + c.cls} title={c.day}>
            <span className="pn">{c.i + 1}</span>
            <span className="pw">{parseDay(c.day).toLocaleDateString("en-IE", { weekday: "short" })}</span>
          </div>
        ))}
      </div>
      <p className="legend small"><span className="y" /> taken <span className="n" /> missed <span className="t" /> today <span className="brk" /> break</p>
    </section>
  );
}

const PACKS = [
  { label: "21 pills + 7-day break", a: 21, b: 7 },
  { label: "24 pills + 4-day break", a: 24, b: 4 },
  { label: "28 pills, no break", a: 28, b: 0 },
  { label: "Every day (no pack)", a: 0, b: 0 },
];
function PackForm({ m, onDone }: { m: Med; onDone: () => void }) {
  const cur = packDay(m, today());
  const [type, setType] = useState(String(PACKS.findIndex((p) => p.a === (m.pack_active ?? 21) && p.b === (m.pack_break ?? 7)) >= 0 ? PACKS.findIndex((p) => p.a === (m.pack_active ?? 21) && p.b === (m.pack_break ?? 7)) : 0));
  const [dayN, setDayN] = useState(String(cur?.n ?? 1));
  const [err, setErr] = useState("");
  const p = PACKS[Number(type)];
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(dayN);
    const patch = p.a === 0
      ? { kind: "regular", pack_active: null, pack_break: 0, pack_start: null }
      : (n >= 1 && n <= p.a + p.b) ? { kind: "pill_pack", pack_active: p.a, pack_break: p.b, pack_start: shift(today(), -(n - 1)) } : null;
    if (!patch) return setErr(`Pack day must be between 1 and ${p.a + p.b}`);
    const { error } = await supabase.from("dieter_meds").update(patch).eq("id", m.id);
    if (error) setErr(errMsg(error)); else onDone();
  }
  return (
    <form className="packform" onSubmit={save}>
      <label>Pack type<select value={type} onChange={(e) => setType(e.target.value)}>{PACKS.map((x, i) => <option key={i} value={i}>{x.label}</option>)}</select></label>
      {p.a > 0 && <label>Which day of the pack is today?<input type="number" inputMode="numeric" min={1} max={p.a + p.b} value={dayN} onChange={(e) => setDayN(e.target.value)} /></label>}
      {p.a > 0 && <p className="small mut">Days {p.a + 1}–{p.a + p.b > p.a ? p.a + p.b : p.a} are break days with no reminders.{p.b === 0 ? " No break days." : ""}</p>}
      <button className="pri">Save</button>
      {err && <p className="note err">{err}</p>}
    </form>
  );
}

function AddMed({ householdId, onAdded }: { householdId: string | null; onAdded: () => void }) {
  const [f, setF] = useState({ name: "", dose: "", at: "08:00", type: "3", dayN: "1" });
  const [err, setErr] = useState("");
  const p = PACKS[Number(f.type)];
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return;
    const pack = p.a > 0 ? { kind: "pill_pack", pack_active: p.a, pack_break: p.b, pack_start: shift(today(), -(Math.max(1, Number(f.dayN)) - 1)) } : {};
    const { error } = await supabase.from("dieter_meds").insert({ household_id: householdId, name: f.name.trim(), dose: f.dose.trim(), at_time: f.at, ...pack });
    if (error) return setErr(errMsg(error));
    setF({ name: "", dose: "", at: f.at, type: "3", dayN: "1" }); setErr(""); onAdded();
  }
  return (
    <form className="stack addmed" onSubmit={add}>
      <h3>Add medication</h3>
      <div className="grid3">
        <label>Name<input value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Iron" /></label>
        <label>Dose<input value={f.dose} maxLength={40} onChange={(e) => setF({ ...f, dose: e.target.value })} placeholder="e.g. 1 tablet" /></label>
        <label>Time<input type="time" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} required /></label>
      </div>
      <div className="grid2">
        <label>Type<select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{PACKS.map((x, i) => <option key={i} value={i}>{x.a ? "Pill pack: " + x.label : "Every day"}</option>)}</select></label>
        {p.a > 0 && <label>Today is pack day<input type="number" inputMode="numeric" min={1} max={p.a + p.b} value={f.dayN} onChange={(e) => setF({ ...f, dayN: e.target.value })} /></label>}
      </div>
      <button className="pri" disabled={!f.name.trim()}>Add</button>
      {err && <p className="note err">{err}</p>}
    </form>
  );
}
