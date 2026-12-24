import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  supabase, VAPID, errMsg, ymd, parseDay, today,
  type Profile, type Entry, type Weight, type Activity, type ShopItem, type Med, type Dose,
} from "./supabase";
import { MEALS, PLAN, SNACKS, SHOPPING_SEED, SHOP_CATS, DINNERS, LUNCHES, BREAKFASTS, type Meal, type Idea } from "./data";
import { TargetsForm } from "./App";
import { THEMES, loadAppearance, applyAppearance, type Appearance } from "./theme";

export type Ctx = {
  uid: string;
  me: Profile;
  members: Profile[];
  name: (id: string | null) => string;
  viewing: string;
  setViewing: (id: string) => void;
  reloadMembers: () => void;
};

/** Re-run `load` whenever any of `tables` changes (Supabase realtime). */
function useLive(tables: string[], load: () => void) {
  const key = tables.join(",");
  useEffect(() => {
    load();
    let ch = supabase.channel("live-" + key + Math.random().toString(36).slice(2));
    for (const t of tables) ch = ch.on("postgres_changes", { event: "*", schema: "public", table: t }, () => load());
    ch.subscribe();
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => { supabase.removeChannel(ch); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, load]);
}

function PersonSwitch({ members, viewing, setViewing, uid }: Ctx) {
  if (members.length < 2) return null;
  return (
    <div className="seg" role="group" aria-label="Whose diary">
      {members.map((m) => (
        <button key={m.user_id} aria-pressed={viewing === m.user_id} onClick={() => setViewing(m.user_id)}>
          {m.display_name}{m.user_id === uid ? " (you)" : ""}
        </button>
      ))}
    </div>
  );
}

const fmtDay = (d: string) => {
  if (d === today()) return "Today";
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d === ymd(y)) return "Yesterday";
  return parseDay(d).toLocaleDateString("en-IE", { weekday: "short", day: "numeric", month: "short" });
};
const shift = (d: string, n: number) => { const x = parseDay(d); x.setDate(x.getDate() + n); return ymd(x); };
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit" });

/* ---------------- Today ---------------- */
export function TodayView(ctx: Ctx) {
  const { members, viewing, uid, name } = ctx;
  const person = members.find((m) => m.user_id === viewing) ?? ctx.me;
  const [day, setDay] = useState(today());
  const [entries, setEntries] = useState<Entry[]>([]);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const { data } = await supabase.from("dieter_entries").select("*").eq("user_id", viewing).eq("day", day).order("created_at");
    setEntries(data ?? []);
  }, [viewing, day]);
  useLive(["dieter_entries"], load);

  const kcal = entries.reduce((a, e) => a + e.kcal, 0);
  const prot = entries.reduce((a, e) => a + e.protein, 0);
  const kT = person.kcal_target ?? 2000, pT = person.protein_target ?? 120;

  async function add(meal: Meal, nm: string, k: number, p: number) {
    setErr("");
    const { error } = await supabase.from("dieter_entries").insert({
      household_id: person.household_id, user_id: viewing, created_by: uid, day, meal, name: nm.slice(0, 120), kcal: k, protein: p,
    });
    if (error) setErr(errMsg(error)); else load();
  }
  const [undo, setUndo] = useState<Entry | null>(null);
  const [allSnacks, setAllSnacks] = useState(false);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 7000); return () => clearTimeout(t); }, [undo]);
  async function del(e: Entry) {
    const { error } = await supabase.from("dieter_entries").delete().eq("id", e.id);
    if (error) setErr(errMsg(error)); else { setUndo(e); load(); }
  }
  async function restore() {
    if (!undo) return;
    const e = undo; setUndo(null);
    await add(e.meal as Meal, e.name, e.kcal, e.protein);
  }
  const mine = viewing === uid;

  return (
    <>
      <PersonSwitch {...ctx} />
      <div className="daynav">
        <button onClick={() => setDay(shift(day, -1))} aria-label="Previous day">←</button>
        <strong>{fmtDay(day)}</strong>
        <button onClick={() => setDay(shift(day, 1))} disabled={day >= today()} aria-label="Next day">→</button>
        {day !== today() && <button className="chip" onClick={() => setDay(today())}>Today</button>}
      </div>
      <section className="meters">
        <Meter label="Calories" val={kcal} target={kT} unit="kcal" over={kcal > kT} left={kcal > kT ? `${kcal - kT} kcal over` : `${kT - kcal} kcal left`} />
        <Meter label="Protein" val={prot} target={pT} unit="g" left={prot >= pT ? "Protein target hit" : `${pT - prot} g to go`} />
      </section>
      <AskClaude onAdd={add} who={mine ? null : person.display_name} />
      {err && <p className="note err">{err}</p>}
      <section className="meals">
        {MEALS.map(([m, l]) => {
          const E = entries.filter((e) => e.meal === m);
          return (
            <div className="card meal" key={m}>
              <div className="mh"><h3>{l}</h3><span className="mut">{E.reduce((a, e) => a + e.kcal, 0)} kcal · {E.reduce((a, e) => a + e.protein, 0)} g</span></div>
              {E.length === 0 ? <p className="mut small">Nothing logged</p> : (
                <ul>
                  {E.map((e) => (
                    <li key={e.id}>
                      <div><div>{e.name}</div><div className="mut small">{e.kcal} kcal · {e.protein} g · {time(e.created_at)}{e.created_by !== e.user_id ? ` · added by ${name(e.created_by)}` : ""}</div></div>
                      <button className="x" onClick={() => del(e)} aria-label={`Remove ${e.name}`}>×</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </section>
      {undo && <div className="toast" role="status">Removed {undo.name}<button onClick={restore}>Undo</button></div>}
      <AddFood onAdd={add} who={mine ? null : person.display_name} />
      <MealIdeas left={kT - kcal} protLeft={pT - prot} logged={entries.map((e) => e.meal)}
        onLog={(meal, d, mult) => add(meal, d.name + (mult !== 1 ? ` (${mult}×)` : ""), Math.round(d.kcal * mult), Math.round(d.protein * mult))}
        householdId={person.household_id} />
      <section className="card">
        <h2>Healthy snacks</h2>
        <p className="mut small">One tap adds it to {mine ? "your" : `${person.display_name}'s`} snacks for {fmtDay(day).toLowerCase()}.</p>
        <div className="snacks">
          {(allSnacks ? SNACKS : SNACKS.slice(0, 4)).map((s) => (
            <button key={s.name} className="snack" onClick={() => add("snacks", s.name, s.kcal, s.protein)}>
              <span className="sn">{s.name}</span>
              <span className="mut small">{s.kcal} kcal · {s.protein} g · {s.note}</span>
              <span className="plus" aria-hidden="true">+</span>
            </button>
          ))}
        </div>
        <button className="link" onClick={() => setAllSnacks(!allSnacks)}>{allSnacks ? "Show fewer" : `Show all ${SNACKS.length} snacks`}</button>
      </section>
    </>
  );
}

const IDEAS: Record<"breakfast" | "lunch" | "dinner", Idea[]> = { breakfast: BREAKFASTS, lunch: LUNCHES, dinner: DINNERS };
// rough share of the day's calories each meal should take, used to size suggestions
const SHARE = { breakfast: 0.25, lunch: 0.35, dinner: 0.4 };

function MealIdeas({ left, protLeft, logged, onLog, householdId }: {
  left: number; protLeft: number; logged: string[]; householdId: string | null;
  onLog: (meal: Meal, d: Idea, mult: number) => Promise<void>;
}) {
  const h = new Date().getHours();
  const order = ["breakfast", "lunch", "dinner"] as const;
  const byTime = h < 11 ? 0 : h < 16 ? 1 : 2;
  // start on the next meal that hasn't been logged yet (from the current time onward)
  const firstOpen = order.slice(byTime).find((m) => !logged.includes(m)) ?? order[byTime];
  const [meal, setMeal] = useState<"breakfast" | "lunch" | "dinner">(firstOpen);
  const [msg, setMsg] = useState("");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState("");
  // calories to aim for at this meal: what's left, minus room for meals still to come
  const later = (["breakfast", "lunch", "dinner"] as const).filter((m) => SHARE[m] && m !== meal && !logged.includes(m)
    && ["breakfast", "lunch", "dinner"].indexOf(m) > ["breakfast", "lunch", "dinner"].indexOf(meal));
  const reserve = later.reduce((a, m) => a + SHARE[m], 0);
  const budget = left <= 0 ? 0 : Math.round(left * (SHARE[meal] / (SHARE[meal] + reserve)));
  const ideas = IDEAS[meal].map((d) => {
    const mult = budget <= 0 || budget >= d.kcal ? 1 : Math.max(0.5, Math.floor((budget / d.kcal) * 4) / 4);
    const k = Math.round(d.kcal * mult), p = Math.round(d.protein * mult);
    const score = budget <= 0 ? -k : -Math.abs(budget - k) / 80 + p / 8 + (mult === 1 ? 1 : 0);
    return { d, mult, k, p, score };
  }).sort((a, b) => b.score - a.score);
  const shown = more ? ideas : ideas.slice(0, 3);
  async function toList(d: Idea) {
    setBusy(d.name);
    const { error } = await supabase.from("dieter_shopping").insert(d.shop.map((x) => ({ ...x, household_id: householdId })));
    setBusy("");
    setMsg(error ? errMsg(error) : `Added ${d.shop.length} items to the shopping list`);
  }
  async function log(d: Idea, mult: number) {
    setBusy(d.name); await onLog(meal, d, mult); setBusy("");
    setMsg(`Logged ${d.name.toLowerCase()} as ${meal}`);
  }
  return (
    <section className="card">
      <h2>Meal ideas</h2>
      <div className="seg">
        {(["breakfast", "lunch", "dinner"] as const).map((m) => (
          <button key={m} aria-pressed={meal === m} onClick={() => { setMeal(m); setMore(false); setMsg(""); }}>{m[0].toUpperCase() + m.slice(1)}</button>
        ))}
      </div>
      <p className="mut small">
        {left > 0 ? `About ${budget} kcal fits ${meal} today (${left} kcal and ${Math.max(protLeft, 0)} g protein left overall).` : "You're at your calorie target, so these are the lightest options."}
        {logged.includes(meal) ? ` ${meal[0].toUpperCase() + meal.slice(1)} is already logged.` : ""}
      </p>
      <ul className="ideas">
        {shown.map(({ d, mult, k, p }) => (
          <li key={d.name}>
            <div className="ih"><b>{d.name}</b><span className="mut small">{k} kcal · {p} g protein · {d.mins} min{mult !== 1 ? ` · ${mult}× portion` : ""}</span></div>
            <details><summary>How to make it</summary><p className="small">{d.steps}</p></details>
            <div className="btn2">
              <button className="pri" disabled={busy === d.name} onClick={() => log(d, mult)}>Log as {meal}</button>
              <button disabled={busy === d.name} onClick={() => toList(d)}>Add to list</button>
            </div>
          </li>
        ))}
      </ul>
      {ideas.length > 3 && <button className="link" onClick={() => setMore(!more)}>{more ? "Show fewer" : `Show all ${ideas.length} ${meal} ideas`}</button>}
      {msg && <p className="note">{msg}</p>}
    </section>
  );
}

function Meter({ label, val, target, unit, left, over }: { label: string; val: number; target: number; unit: string; left: string; over?: boolean }) {
  return (
    <div className="card meter">
      <div className="mut small">{label}</div>
      <div className="big">{val}<small> / {target} {unit}</small></div>
      <div className="bar"><i className={over ? "over" : ""} style={{ width: Math.min(100, (val / target) * 100) + "%" }} /></div>
      <div className="mut small">{left}</div>
    </div>
  );
}

type AiItem = { name: string; kcal: number; protein: number; meal: Meal; halal_note?: string; keep: boolean };

async function shrink(file: File): Promise<{ data: string; type: string }> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.8);
  return { data: url.split(",")[1], type: "image/jpeg" };
}

function AskClaude({ onAdd, who }: { onAdd: (m: Meal, n: string, k: number, p: number) => Promise<void>; who: string | null }) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ data: string; type: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<AiItem[] | null>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function pickPhoto(f: File | undefined) {
    if (!f) return;
    try { const s = await shrink(f); setPhoto({ ...s, url: "data:image/jpeg;base64," + s.data }); setErr(""); }
    catch { setErr("Couldn't read that photo"); }
  }
  async function ask() {
    setBusy(true); setErr(""); setItems(null); setNote("");
    const { data, error } = await supabase.functions.invoke("dieter-ai", {
      body: { text, image: photo?.data ?? null, mediaType: photo?.type, hour: new Date().getHours() },
    });
    setBusy(false);
    if (error) {
      let m = "Claude couldn't do that right now";
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) m = b.error; } catch { /* keep default */ }
      return setErr(m);
    }
    const list = (data?.items ?? []) as AiItem[];
    setItems(list.map((i) => ({ ...i, keep: true })));
    setNote(data?.note ?? "");
    if (!list.length) setErr(data?.note || "No food found. Try describing it.");
  }
  async function save() {
    for (const i of items ?? []) if (i.keep && i.name.trim()) await onAdd(i.meal, i.name.trim(), i.kcal, i.protein);
    setItems(null); setText(""); setPhoto(null); setNote("");
  }
  const upd = (ix: number, patch: Partial<AiItem>) => setItems((l) => l!.map((x, j) => (j === ix ? { ...x, ...patch } : x)));
  const total = (items ?? []).filter((i) => i.keep);

  return (
    <section className="card ai">
      <h2>Ask Claude{who ? ` for ${who}` : ""}</h2>
      <p className="mut small">Say what you ate or snap your plate. Claude works out the calories and protein; you check them before saving.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={600} rows={2}
        placeholder="e.g. 2 scrambled eggs, a slice of toast and a coffee with milk" aria-label="What did you eat?" />
      {photo && (
        <div className="ph"><img src={photo.url} alt="Your meal" /><button className="x" onClick={() => setPhoto(null)} aria-label="Remove photo">×</button></div>
      )}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="row wrap">
        <button type="button" onClick={() => fileRef.current?.click()}>{photo ? "Retake photo" : "Take or choose photo"}</button>
        <button type="button" className="pri" disabled={busy || (!text.trim() && !photo)} onClick={ask}>{busy ? "Claude is thinking…" : "Work it out"}</button>
      </div>
      {err && <p className="note err">{err}</p>}
      {items && items.length > 0 && (
        <div className="airesult">
          <ul>
            {items.map((i, ix) => (
              <li key={ix} className={i.keep ? "" : "off"}>
                <input type="checkbox" checked={i.keep} onChange={() => upd(ix, { keep: !i.keep })} aria-label={`Keep ${i.name}`} />
                <div className="aif">
                  <input value={i.name} onChange={(e) => upd(ix, { name: e.target.value })} aria-label="Item" />
                  <div className="aigrid">
                    <label>kcal<input type="number" inputMode="numeric" value={i.kcal} onChange={(e) => upd(ix, { kcal: Number(e.target.value) || 0 })} /></label>
                    <label>Protein g<input type="number" inputMode="numeric" value={i.protein} onChange={(e) => upd(ix, { protein: Number(e.target.value) || 0 })} /></label>
                    <label>Meal<select value={i.meal} onChange={(e) => upd(ix, { meal: e.target.value as Meal })}>{MEALS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select></label>
                  </div>
                  {i.halal_note && <p className="note err">Halal check: {i.halal_note}</p>}
                </div>
              </li>
            ))}
          </ul>
          {note && <p className="mut small">{note}</p>}
          <div className="row wrap">
            <button className="pri" disabled={!total.length} onClick={save}>
              Save {total.length} item{total.length === 1 ? "" : "s"} · {total.reduce((a, i) => a + i.kcal, 0)} kcal · {total.reduce((a, i) => a + i.protein, 0)} g
            </button>
            <button onClick={() => setItems(null)}>Discard</button>
          </div>
        </div>
      )}
    </section>
  );
}

function AddFood({ onAdd, who }: { onAdd: (m: Meal, n: string, k: number, p: number) => Promise<void>; who: string | null }) {
  const hour = new Date().getHours();
  const [meal, setMeal] = useState<Meal>(hour < 11 ? "breakfast" : hour < 16 ? "lunch" : "dinner");
  const [preset, setPreset] = useState("");
  const [portion, setPortion] = useState(1);
  const [nm, setNm] = useState("");
  const [k, setK] = useState("");
  const [p, setP] = useState("");
  function pick(i: string, mult = portion) {
    setPreset(i);
    if (i === "") return;
    const x = PLAN[Number(i)];
    setMeal(x.meal);
    setNm(x.name + (mult !== 1 ? ` (${mult}×)` : ""));
    setK(String(Math.round(x.kcal * mult)));
    setP(String(Math.round(x.protein * mult)));
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!nm.trim()) return;
    await onAdd(meal, nm.trim(), Math.round(Number(k) || 0), Math.round(Number(p) || 0));
    setNm(""); setK(""); setP(""); setPreset(""); setPortion(1);
  }
  return (
    <details className="card add">
      <summary className="h2s">Add food manually{who ? ` to ${who}'s diary` : ""}</summary>
      <form onSubmit={submit}>
      <div className="grid-add">
        <label>Meal<select value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>{MEALS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select></label>
        <label className="wide">From the meal plan
          <select value={preset} onChange={(e) => pick(e.target.value)}>
            <option value="">Choose, or type your own below</option>
            {MEALS.slice(0, 3).map(([m, l]) => (
              <optgroup key={m} label={l}>{PLAN.map((x, i) => x.meal === m && <option key={i} value={i}>{x.name} · {x.kcal} kcal</option>)}</optgroup>
            ))}
          </select>
        </label>
        <label>Portion
          <select value={portion} onChange={(e) => { const v = Number(e.target.value); setPortion(v); pick(preset, v); }}>
            <option value={0.5}>Half</option><option value={0.75}>¾ (smaller)</option><option value={1}>Plan size</option><option value={1.25}>1¼</option><option value={1.5}>1½</option>
          </select>
        </label>
      </div>
      <label>What did you eat?<input value={nm} maxLength={120} onChange={(e) => setNm(e.target.value)} placeholder="e.g. chicken shawarma wrap" /></label>
      <div className="grid2">
        <label>Calories<input type="number" inputMode="numeric" min={0} max={5000} value={k} onChange={(e) => setK(e.target.value)} /></label>
        <label>Protein (g)<input type="number" inputMode="numeric" min={0} max={400} value={p} onChange={(e) => setP(e.target.value)} /></label>
      </div>
      <button className="pri" disabled={!nm.trim()}>Add</button>
      </form>
    </details>
  );
}

/* ---------------- Progress ---------------- */
export function ProgressView(ctx: Ctx) {
  const { members, viewing, uid, name } = ctx;
  const person = members.find((m) => m.user_id === viewing) ?? ctx.me;
  const [ws, setWs] = useState<Weight[]>([]);
  const [v, setV] = useState("");
  const [msg, setMsg] = useState("");
  const [, tick] = useState(0);
  const load = useCallback(async () => {
    const { data } = await supabase.from("dieter_weights").select("*").eq("user_id", viewing).order("day");
    setWs(data ?? []);
  }, [viewing]);
  useLive(["dieter_weights"], load);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);

  const ws0 = String(person.weigh_start ?? "06:00").slice(0, 5), we0 = String(person.weigh_end ?? "10:00").slice(0, 5);
  const now = new Date();
  const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const open = hm >= ws0 && hm <= we0;
  const todays = ws.find((w) => w.day === today());

  const last = ws[ws.length - 1];
  let avg: number | null = null;
  if (last) { const from = shift(last.day, -6); const r = ws.filter((w) => w.day >= from); avg = r.reduce((a, w) => a + Number(w.kg), 0) / r.length; }
  const start = Number(person.start_weight ?? ws[0]?.kg ?? 0), goal = Number(person.goal_weight ?? 0);
  const cur = avg ?? start, lost = start - cur, need = start - goal;
  const pct = need > 0 ? Math.max(0, Math.min(100, (lost / need) * 100)) : 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    const kg = Math.round(Number(v) * 10) / 10;
    if (!(kg >= 30 && kg <= 300)) return setMsg("Enter a weight in kg");
    const { error } = await supabase.from("dieter_weights").upsert(
      { household_id: person.household_id, user_id: viewing, created_by: uid, day: today(), kg },
      { onConflict: "user_id,day" },
    );
    if (error) return setMsg(errMsg(error));
    setV(""); load();
  }

  return (
    <>
      <PersonSwitch {...ctx} />
      <section className="card">
        <h2>{person.display_name}'s weigh-in</h2>
        <p className={"window " + (todays || open ? "open" : "shut")}>
          {todays ? `Logged ${Number(todays.kg).toFixed(1)} kg today` : open ? `Window open until ${we0}` : `Window ${ws0}–${we0} · closed`}
        </p>
        {todays && <p className="mut small">Window {ws0}–{we0}{open ? ". You can still update it until " + we0 + "." : "."}</p>}
        {(open || !todays) && (
          <form className="row" onSubmit={save}>
            <input type="number" step="0.1" inputMode="decimal" placeholder={open ? "Today's weight (kg)" : "Opens at " + ws0} value={v} onChange={(e) => setV(e.target.value)} disabled={!open} aria-label="Weight in kg" />
            <button className="pri" disabled={!open || !v}>{todays ? "Update" : "Save"}</button>
          </form>
        )}
        {msg && <p className="note err">{msg}</p>}
        <p className="mut small">Weigh in after the toilet, before eating or drinking. You'll get a notification when the window opens, and another 30 minutes before it closes.</p>
      </section>
      <section className="stats">
        <Stat l="Latest" v={last ? Number(last.kg).toFixed(1) + " kg" : "—"} />
        <Stat l="7-day average" v={avg != null ? avg.toFixed(1) + " kg" : "—"} />
        <Stat l="Change since start" v={start && avg != null ? (lost > 0.04 ? "−" : lost < -0.04 ? "+" : "") + Math.abs(lost).toFixed(1) + " kg" : "—"} />
        <Stat l={`To goal${goal ? ` (${goal} kg)` : ""}`} v={goal ? `${Math.max(0, cur - goal).toFixed(1)} kg · ${Math.round(pct)}%` : "Set a goal"} />
      </section>
      <section className="card"><WeightChart ws={ws} goal={goal} /></section>
      <section className="card">
        <h2>Weigh-in history</h2>
        {ws.length === 0 ? <p className="mut small">No weigh-ins yet.</p> : (
          <ul className="plain">
            {[...ws].reverse().slice(0, 30).map((w) => (
              <li key={w.id}><span>{fmtDay(w.day)}</span><b>{Number(w.kg).toFixed(1)} kg</b>{w.created_by !== w.user_id && <span className="mut small">by {name(w.created_by)}</span>}</li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
const Stat = ({ l, v }: { l: string; v: string }) => <div className="card stat"><span className="mut small">{l}</span><b>{v}</b></div>;

function WeightChart({ ws, goal }: { ws: Weight[]; goal: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const h = 260, pad = { l: 40, r: 12, t: 16, b: 26 };
  const body = useMemo(() => {
    if (!ws.length) return null;
    const vals = ws.map((x) => Number(x.kg)).concat(goal ? [goal] : []);
    const lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1);
    const t0 = parseDay(ws[0].day).getTime(), t1 = Math.max(parseDay(ws[ws.length - 1].day).getTime(), t0 + 6 * 864e5);
    const X = (d: string) => pad.l + ((parseDay(d).getTime() - t0) / (t1 - t0)) * (w - pad.l - pad.r);
    const Y = (v: number) => pad.t + ((hi - v) / (hi - lo)) * (h - pad.t - pad.b);
    const step = hi - lo > 12 ? 4 : hi - lo > 6 ? 2 : 1;
    const ticks: number[] = []; for (let v = lo; v <= hi; v += step) ticks.push(v);
    return { X, Y, ticks };
  }, [ws, goal, w]);
  return (
    <div ref={ref} className="chart">
      {!body ? <p className="mut center-s">Log a weight to start the chart</p> : (
        <svg width={w} height={h} role="img" aria-label="Weight over time">
          {body.ticks.map((v) => (
            <g key={v}><line x1={pad.l} x2={w - pad.r} y1={body.Y(v)} y2={body.Y(v)} className="grid" /><text x={pad.l - 6} y={body.Y(v) + 4} textAnchor="end" className="tick">{v}</text></g>
          ))}
          {goal > 0 && <><line x1={pad.l} x2={w - pad.r} y1={body.Y(goal)} y2={body.Y(goal)} className="goal" /><text x={w - pad.r} y={body.Y(goal) - 6} textAnchor="end" className="goalt">Goal {goal} kg</text></>}
          <polyline className="line" points={ws.map((x) => `${body.X(x.day)},${body.Y(Number(x.kg))}`).join(" ")} />
          {ws.map((x) => <circle key={x.id} cx={body.X(x.day)} cy={body.Y(Number(x.kg))} r={4} className="dot"><title>{`${x.day}: ${x.kg} kg`}</title></circle>)}
          <text x={pad.l} y={h - 6} className="tick">{parseDay(ws[0].day).toLocaleDateString("en-IE", { day: "numeric", month: "short" })}</text>
          <text x={w - pad.r} y={h - 6} textAnchor="end" className="tick">{parseDay(ws[ws.length - 1].day).toLocaleDateString("en-IE", { day: "numeric", month: "short" })}</text>
        </svg>
      )}
    </div>
  );
}

/* ---------------- Shopping ---------------- */
export function ShopView(ctx: Ctx) {
  const { me, name } = ctx;
  const [items, setItems] = useState<ShopItem[]>([]);
  const [nm, setNm] = useState("");
  const [cat, setCat] = useState("Other");
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const { data } = await supabase.from("dieter_shopping").select("*").order("created_at");
    setItems(data ?? []);
  }, []);
  useLive(["dieter_shopping"], load);
  const run = async (p: PromiseLike<{ error: unknown }>) => { const { error } = await p; if (error) setErr(errMsg(error)); else { setErr(""); load(); } };

  const toggle = (i: ShopItem) => run(supabase.from("dieter_shopping").update({ checked: !i.checked, checked_by: i.checked ? null : ctx.uid }).eq("id", i.id));
  const add = (e: React.FormEvent) => { e.preventDefault(); if (!nm.trim()) return; run(supabase.from("dieter_shopping").insert({ household_id: me.household_id, name: nm.trim(), category: cat })); setNm(""); };
  const seed = () => {
    const have = new Set(items.map((i) => i.name.toLowerCase()));
    const rows = SHOPPING_SEED.filter((s) => !have.has(s.name.toLowerCase())).map((s) => ({ ...s, household_id: me.household_id }));
    if (rows.length) run(supabase.from("dieter_shopping").insert(rows));
  };
  const newWeek = () => run(supabase.from("dieter_shopping").update({ checked: false, checked_by: null }).eq("household_id", me.household_id!).eq("checked", true));
  const clearDone = () => run(supabase.from("dieter_shopping").delete().eq("household_id", me.household_id!).eq("checked", true));
  const remove = (id: string) => run(supabase.from("dieter_shopping").delete().eq("id", id));

  const left = items.filter((i) => !i.checked).length;
  const cats = [...new Set([...SHOP_CATS, ...items.map((i) => i.category)])].filter((c) => items.some((i) => i.category === c));
  return (
    <>
      <section className="card">
        <h2>Weekly shopping list</h2>
        <p className="mut small">{items.length ? `${left} of ${items.length} left to buy. Shared live between you both.` : "Empty. Load the meal plan list to get started."}</p>
        <div className="row wrap">
          <button className="chip" onClick={seed}>+ Meal plan list</button>
          <button className="chip" onClick={newWeek} disabled={!items.some((i) => i.checked)}>Untick all</button>
          <button className="chip" onClick={clearDone} disabled={!items.some((i) => i.checked)}>Clear ticked</button>
        </div>
        <form className="shopadd" onSubmit={add}>
          <input value={nm} maxLength={80} onChange={(e) => setNm(e.target.value)} placeholder="Add an item" aria-label="Item" />
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Aisle">{SHOP_CATS.map((c) => <option key={c}>{c}</option>)}</select>
          <button className="pri">Add</button>
        </form>
        {err && <p className="note err">{err}</p>}
      </section>
      {cats.map((c) => (
        <section className="card" key={c}>
          <h3>{c}</h3>
          <ul className="checks">
            {items.filter((i) => i.category === c).map((i) => (
              <li key={i.id} className={i.checked ? "done" : ""}>
                <label><input type="checkbox" checked={i.checked} onChange={() => toggle(i)} />
                  <span className="it"><span className="nm">{i.name}</span>{i.checked && i.checked_by && <span className="mut small">ticked by {name(i.checked_by)}</span>}</span>
                </label>
                <button className="x" onClick={() => remove(i.id)} aria-label={`Delete ${i.name}`}>×</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/* ---------------- Meds ---------------- */
export function MedsView(ctx: Ctx) {
  const { uid, me, members } = ctx;
  const [meds, setMeds] = useState<Med[]>([]);
  const [doses, setDoses] = useState<Dose[]>([]);
  const [f, setF] = useState({ name: "", dose: "", at: "07:30" });
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState("");
  const load = useCallback(async () => {
    const [{ data: m }, { data: d }] = await Promise.all([
      supabase.from("dieter_meds").select("*").order("at_time"),
      supabase.from("dieter_med_doses").select("*").gte("day", shift(today(), -6)),
    ]);
    setMeds(m ?? []); setDoses(d ?? []);
  }, []);
  useLive(["dieter_meds", "dieter_med_doses"], load);
  const run = async (p: PromiseLike<{ error: unknown }>) => { const { error } = await p; if (error) setErr(errMsg(error)); else { setErr(""); load(); } };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return;
    run(supabase.from("dieter_meds").insert({ household_id: me.household_id, name: f.name.trim(), dose: f.dose.trim(), at_time: f.at }));
    setF({ name: "", dose: "", at: f.at });
  };
  const takeNow = (m: Med) => run(supabase.from("dieter_med_doses").insert({ household_id: me.household_id, med_id: m.id, user_id: uid, day: today(), taken_by: uid }));
  const undo = (d: Dose) => run(supabase.from("dieter_med_doses").delete().eq("id", d.id));
  const days = Array.from({ length: 7 }, (_, i) => shift(today(), i - 6));

  return (
    <>
      {members.map((p) => {
        const list = meds.filter((m) => m.user_id === p.user_id);
        const isMe = p.user_id === uid;
        if (!isMe && list.length === 0) return null;
        return (
          <section className="card" key={p.user_id}>
            <h2>{isMe ? "Your medication" : `${p.display_name}'s medication`}</h2>
            {list.length === 0 && <p className="mut small">No medication added yet.</p>}
            <ul className="meds">
              {list.map((m) => {
                const d = doses.find((x) => x.med_id === m.id && x.day === today());
                return (
                  <li key={m.id} className={m.active ? "" : "paused"}>
                    <div className="mt">
                      <div><b>{m.name}</b> {m.dose && <span className="mut">{m.dose}</span>}<div className="mut small">Daily at {m.at_time.slice(0, 5)}{m.active ? "" : " · paused"}</div></div>
                      {d ? <span className="ok">Taken {time(d.taken_at)}</span> : <span className="due">Not taken today</span>}
                    </div>
                    <div className="week" aria-label="Last 7 days">
                      {days.map((dy) => <span key={dy} title={dy} className={doses.some((x) => x.med_id === m.id && x.day === dy) ? "y" : dy === today() ? "t" : m.created_at && dy < ymd(new Date(m.created_at)) ? "z" : "n"}>{parseDay(dy).toLocaleDateString("en-IE", { weekday: "narrow" })}</span>)}
                    </div>
                    {isMe && (
                      <div className="row wrap">
                        {d ? <button onClick={() => undo(d)}>Undo</button> : <button className="pri" onClick={() => takeNow(m)}>Mark as taken</button>}
                        <button onClick={() => run(supabase.from("dieter_meds").update({ active: !m.active }).eq("id", m.id))}>{m.active ? "Pause reminders" : "Resume"}</button>
                        {confirmDel === m.id
                          ? <button className="x-txt" onClick={() => { setConfirmDel(""); run(supabase.from("dieter_meds").delete().eq("id", m.id)); }}>Tap again to delete</button>
                          : <button className="x-txt" onClick={() => setConfirmDel(m.id)}>Delete</button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {isMe && (
              <form className="stack addmed" onSubmit={add}>
                <h3>Add a medication reminder</h3>
                <div className="grid3">
                  <label>Name<input value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Levothyroxine" /></label>
                  <label>Dose<input value={f.dose} maxLength={40} onChange={(e) => setF({ ...f, dose: e.target.value })} placeholder="e.g. 50 mcg" /></label>
                  <label>Time<input type="time" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} required /></label>
                </div>
                <button className="pri" disabled={!f.name.trim()}>Add reminder</button>
              </form>
            )}
          </section>
        );
      })}
      {err && <p className="note err">{err}</p>}
      <section className="card">
        <h3>How reminders work</h3>
        <ul className="bul">
          <li>You get an alert at the set time that stays on screen with a "Mark as taken" button (on Android and desktop; on iPhone, tap it to open this page).</li>
          <li>If it isn't marked, it keeps reminding you: every 5 minutes for the first 30 minutes, then every 10 minutes for up to 3 hours. Doses due at the same time come as one reminder.</li>
          <li>Your partner is told if it still isn't marked after 30 minutes, and again after 90.</li>
          <li>A web app can't ring like an alarm clock or bypass silent mode. For the most important doses, also set an alarm on your phone.</li>
        </ul>
      </section>
    </>
  );
}

/* ---------------- Feed ---------------- */
const VERB: Record<string, string> = {
  added_food: "logged", edited_food: "edited", removed_food: "removed",
  added_weight: "weighed in:", edited_weight: "changed a weigh-in:", removed_weight: "removed a weigh-in:",
  targets: "updated targets:", took_med: "took", weigh_window: "changed their weigh-in window to", joined: "",
};
export function FeedView(ctx: Ctx) {
  const { name } = ctx;
  const [rows, setRows] = useState<Activity[]>([]);
  const [who, setWho] = useState<string>("all");
  const load = useCallback(async () => {
    const { data } = await supabase.from("dieter_activity").select("*").order("created_at", { ascending: false }).limit(150);
    setRows(data ?? []);
  }, []);
  useLive(["dieter_activity"], load);
  const shown = rows.filter((r) => who === "all" || r.actor_id === who);
  let lastDay = "";
  return (
    <>
      <section className="card">
        <h2>Activity</h2>
        <p className="mut small">Everything either of you adds, edits or deletes shows here, so nothing slips through.</p>
        <div className="seg">
          <button aria-pressed={who === "all"} onClick={() => setWho("all")}>Everyone</button>
          {ctx.members.map((m) => <button key={m.user_id} aria-pressed={who === m.user_id} onClick={() => setWho(m.user_id)}>{m.display_name}</button>)}
        </div>
      </section>
      <section className="card">
        {shown.length === 0 && <p className="mut small">No activity yet.</p>}
        <ul className="feed">
          {shown.map((r) => {
            const d = ymd(new Date(r.created_at));
            const head = d !== lastDay ? (lastDay = d, <li className="fd" key={"d" + r.id}>{fmtDay(d)}</li>) : null;
            const forWho = r.subject_id && r.subject_id !== r.actor_id ? ` for ${name(r.subject_id)}` : "";
            const sameDay = " on " + new Date(r.created_at).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" }).replace(",", "");
            const details = r.details.endsWith(sameDay) ? r.details.slice(0, -sameDay.length) : r.details;
            const txt = r.action === "joined" ? "joined Dieter" : `${VERB[r.action] ?? r.action} ${details}${forWho}`;
            return [head, (
              <li key={r.id} className={"fi " + r.action}>
                <span className="who">{name(r.actor_id)}</span> {txt}
                <span className="mut small"> · {time(r.created_at)}</span>
              </li>
            )];
          })}
        </ul>
      </section>
    </>
  );
}

/* ---------------- Settings ---------------- */
function b64ToU8(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
}
export async function registerSW() {
  if (!("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.register("/sw.js");
}
export function SettingsView(ctx: Ctx) {
  const { me, reloadMembers } = ctx;
  const [code, setCode] = useState("");
  const [push, setPush] = useState<"on" | "off" | "denied" | "unsupported" | "ios">("off");
  const [msg, setMsg] = useState("");
  const [win, setWin] = useState({ s: String(me.weigh_start ?? "06:00").slice(0, 5), e: String(me.weigh_end ?? "10:00").slice(0, 5) });

  useEffect(() => {
    supabase.from("dieter_households").select("invite_code").maybeSingle().then(({ data }) => setCode(data?.invite_code ?? ""));
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (!("Notification" in window) || !("PushManager" in window)) return setPush(ios && !standalone ? "ios" : "unsupported");
      if (Notification.permission === "denied") return setPush("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setPush(sub ? "on" : "off");
    })();
  }, []);

  async function enablePush() {
    setMsg("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setPush(perm === "denied" ? "denied" : "off");
      const reg = (await registerSW())!;
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID) });
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await supabase.from("dieter_push_subs").delete().eq("endpoint", j.endpoint);
      const { error } = await supabase.from("dieter_push_subs").insert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
      if (error) throw error;
      setPush("on");
      reg.showNotification("Notifications are on", { body: "You'll get check-ins, weigh-in, meal and medication reminders.", icon: "/icon-192.png" });
    } catch (e) { setMsg(errMsg(e)); }
  }
  async function disablePush() {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await supabase.from("dieter_push_subs").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
    setPush("off");
  }
  async function saveWindow(e: React.FormEvent) {
    e.preventDefault();
    if (win.s >= win.e) return setMsg("The window must start before it ends");
    const { error } = await supabase.from("dieter_profiles").update({ weigh_start: win.s, weigh_end: win.e }).eq("user_id", me.user_id);
    setMsg(error ? errMsg(error) : "Weigh-in window saved");
    reloadMembers();
  }

  return (
    <>
      <AppearanceCard />
      <section className="card stack">
        <h2>Notifications</h2>
        {push === "on" && <><p className="ok">On for this device.</p><button onClick={disablePush}>Turn off on this device</button></>}
        {push === "off" && <><p className="mut small">Morning check-in (08:00), weigh-in window alerts, meal reminders (13:00, 20:00), medication reminders, and alerts when your partner logs something.</p><button className="pri" onClick={enablePush}>Turn on notifications</button></>}
        {push === "denied" && <p className="note err">Notifications are blocked for this site. Allow them in your browser or phone settings, then come back.</p>}
        {push === "ios" && <p className="note">On iPhone: tap Share, then <b>Add to Home Screen</b>, open Dieter from your home screen and come back here to turn notifications on.</p>}
        {push === "unsupported" && <p className="note">This browser doesn't support push notifications. Try Chrome, or add Dieter to your home screen.</p>}
      </section>
      <section className="card stack">
        <h2>Daily weigh-in window</h2>
        <p className="mut small">Weights can only be saved for today, inside this window. Changes show in the activity feed.</p>
        <form onSubmit={saveWindow}>
          <div className="grid2">
            <label>From<input type="time" value={win.s} onChange={(e) => setWin({ ...win, s: e.target.value })} /></label>
            <label>To<input type="time" value={win.e} onChange={(e) => setWin({ ...win, e: e.target.value })} /></label>
          </div>
          <button className="pri">Save window</button>
        </form>
      </section>
      <TargetsForm me={me} onSaved={reloadMembers} title="Your targets" />
      <section className="card stack">
        <h2>Household</h2>
        <p className="mut small">Invite code for your partner:</p>
        <div className="code">{code || "…"}</div>
        <p className="mut small">Members: {ctx.members.map((m) => m.display_name).join(", ")}</p>
      </section>
      {msg && <p className="note">{msg}</p>}
      <section className="card stack">
        <button onClick={() => supabase.auth.signOut()}>Sign out</button>
      </section>
    </>
  );
}

function AppearanceCard() {
  const [a, setA] = useState<Appearance>(loadAppearance());
  const set = (p: Partial<Appearance>) => { const n = { ...a, ...p }; setA(n); applyAppearance(n); };
  return (
    <section className="card stack">
      <h2>Appearance</h2>
      <div>
        <div className="lbl">Mode</div>
        <div className="seg">
          {(["system", "light", "dark"] as const).map((m) => (
            <button key={m} aria-pressed={a.mode === m} onClick={() => set({ mode: m })}>{m === "system" ? "Auto" : m[0].toUpperCase() + m.slice(1)}</button>
          ))}
        </div>
      </div>
      <div>
        <div className="lbl">Colour theme</div>
        <div className="swatches">
          {THEMES.map((t) => (
            <button key={t.id} className="sw" aria-pressed={a.theme === t.id} onClick={() => set({ theme: t.id })}>
              <span className="dotc" style={{ background: t.swatch }} aria-hidden="true" />{t.name}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="lbl">Text size</div>
        <div className="seg">
          {(["standard", "large"] as const).map((z) => (
            <button key={z} aria-pressed={a.size === z} onClick={() => set({ size: z })}>{z === "standard" ? "Standard" : "Large"}</button>
          ))}
        </div>
      </div>
      <p className="mut small">Saved on this device, so you and Hiba can each pick your own.</p>
    </section>
  );
}
