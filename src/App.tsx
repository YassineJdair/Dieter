import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, errMsg, type Profile } from "./supabase";
import { TodayView, ProgressView, ShopView, MedsView, FeedView, SettingsView } from "./views";
import { syncPush } from "./push";

const TABS = [
  ["today", "Today"],
  ["progress", "Progress"],
  ["shop", "Shop"],
  ["meds", "Meds"],
  ["activity", "Feed"],
] as const;
type Tab = (typeof TABS)[number][0] | "settings";

const tabFromHash = (): Tab => {
  const h = location.hash.replace("#", "");
  return (["today", "progress", "shop", "meds", "activity", "settings"].includes(h) ? h : "today") as Tab;
};

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <div className="center mut">Loading…</div>;
  if (!session) return <AuthScreen />;
  return <Home uid={session.user.id} />;
}

function AuthScreen() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    const r = mode === "in"
      ? await supabase.auth.signInWithPassword({ email, password: pw })
      : await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: location.origin } });
    setBusy(false);
    if (r.error) return setMsg(r.error.message);
    if (mode === "up" && !r.data.session) setMsg("Account created. Check your email to confirm it, then come back here and sign in.");
  }
  return (
    <div className="auth">
      <div className="brand"><img src="/icon-192.png" alt="" width={56} height={56} /><h1>Dieter</h1></div>
      <p className="mut">Meals, weight and meds, tracked together.</p>
      <form onSubmit={submit} className="card stack">
        <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Password<input type="password" required minLength={6} autoComplete={mode === "in" ? "current-password" : "new-password"} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <button className="pri" disabled={busy}>{mode === "in" ? "Sign in" : "Create account"}</button>
        {msg && <p className="note">{msg}</p>}
        <button type="button" className="link" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(""); }}>
          {mode === "in" ? "New here? Create an account" : "Already have an account? Sign in"}
        </button>
      </form>
    </div>
  );
}

function Home({ uid }: { uid: string }) {
  const [members, setMembers] = useState<Profile[] | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [tab, setTab] = useState<Tab>(tabFromHash());
  const [viewing, setViewing] = useState(uid);

  const loadMembers = useCallback(async () => {
    const { data: mine } = await supabase.from("dieter_profiles").select("*").eq("user_id", uid).maybeSingle();
    setMe(mine);
    if (mine?.household_id) {
      const { data } = await supabase.from("dieter_profiles").select("*").eq("household_id", mine.household_id).order("created_at");
      setMembers(data ?? []);
    } else setMembers([]);
  }, [uid]);

  useEffect(() => { loadMembers(); }, [loadMembers]);
  // keep this phone signed up for reminders: re-subscribe silently on every open if permission is granted
  useEffect(() => {
    syncPush();
    const v = () => document.visibilityState === "visible" && syncPush();
    document.addEventListener("visibilitychange", v);
    return () => document.removeEventListener("visibilitychange", v);
  }, []);
  useEffect(() => {
    const ch = supabase.channel("profiles").on("postgres_changes", { event: "*", schema: "public", table: "dieter_profiles" }, loadMembers).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [loadMembers]);
  useEffect(() => {
    const f = () => setTab(tabFromHash());
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const go = (t: Tab) => { location.hash = t; setTab(t); scrollTo(0, 0); };

  if (members === null) return <div className="center mut">Loading…</div>;
  if (!me?.household_id) return <Onboard uid={uid} onDone={loadMembers} />;
  if (!me.kcal_target) return <TargetsFirst me={me} onDone={loadMembers} />;

  const name = (id: string | null) => members.find((m) => m.user_id === id)?.display_name ?? "Someone";
  const ctx = { uid, me, members, name, viewing, setViewing, reloadMembers: loadMembers };

  return (
    <div className="app">
      <header className="top">
        <div className="brand sm"><img src="/icon-192.png" alt="" width={30} height={30} /><strong>Dieter</strong></div>
        <button className={"ghost me" + (tab === "settings" ? " on" : "")} onClick={() => go("settings")} aria-label="Settings">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
          {me.display_name}
        </button>
      </header>
      <main>
        {tab === "today" && <TodayView {...ctx} />}
        {tab === "progress" && <ProgressView {...ctx} />}
        {tab === "shop" && <ShopView {...ctx} />}
        {tab === "meds" && <MedsView {...ctx} />}
        {tab === "activity" && <FeedView {...ctx} />}
        {tab === "settings" && <SettingsView {...ctx} />}
      </main>
      <nav className="tabbar" aria-label="Sections">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => go(k)} aria-current={tab === k ? "page" : undefined}>
            <Icon k={k} />{l}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Onboard({ uid, onDone }: { uid: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  void uid;
  async function create() {
    if (!name.trim()) return setMsg("Enter your name first");
    const { data, error } = await supabase.rpc("dieter_create_household", { p_display_name: name });
    if (error) return setMsg(errMsg(error));
    setCreated(data as string);
  }
  async function join() {
    if (!name.trim() || !code.trim()) return setMsg("Enter your name and the invite code");
    const { error } = await supabase.rpc("dieter_join_household", { p_code: code, p_display_name: name });
    if (error) return setMsg(errMsg(error));
    onDone();
  }
  if (created) return (
    <div className="auth">
      <h1>You're set up</h1>
      <div className="card stack">
        <p>Send this invite code to your partner. They create an account, then choose <b>Join</b> and type it in.</p>
        <div className="code">{created}</div>
        <button onClick={() => navigator.clipboard?.writeText(created).catch(() => {})}>Copy code</button>
        <button className="pri" onClick={onDone}>Continue</button>
      </div>
    </div>
  );
  return (
    <div className="auth">
      <h1>Welcome to Dieter</h1>
      <div className="card stack">
        <label>Your name<input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="e.g. Yassine" /></label>
        <button className="pri" onClick={create}>Start a new household</button>
        <div className="or">or join your partner</div>
        <label>Invite code<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="8-letter code" autoCapitalize="characters" /></label>
        <button onClick={join}>Join</button>
        {msg && <p className="note err">{msg}</p>}
      </div>
    </div>
  );
}

function TargetsFirst({ me, onDone }: { me: Profile; onDone: () => void }) {
  return (
    <div className="auth">
      <h1>Your targets</h1>
      <p className="mut">You can change these any time in Settings.</p>
      <TargetsForm me={me} onSaved={onDone} />
    </div>
  );
}

export function TargetsForm({ me, onSaved, title }: { me: Profile; onSaved: () => void; title?: string }) {
  const [f, setF] = useState({
    kcal_target: me.kcal_target ?? "", protein_target: me.protein_target ?? "",
    start_weight: me.start_weight ?? "", goal_weight: me.goal_weight ?? "", display_name: me.display_name,
  });
  const [msg, setMsg] = useState("");
  const preset = (k: number, p: number) => setF({ ...f, kcal_target: k, protein_target: p });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const num = (v: unknown) => (v === "" || v === null ? null : Number(v));
    const { error } = await supabase.from("dieter_profiles").update({
      display_name: String(f.display_name).trim() || me.display_name,
      kcal_target: num(f.kcal_target), protein_target: num(f.protein_target),
      start_weight: num(f.start_weight), goal_weight: num(f.goal_weight),
    }).eq("user_id", me.user_id);
    if (error) return setMsg(errMsg(error));
    setMsg("Saved");
    onSaved();
  }
  return (
    <form className="card stack" onSubmit={save}>
      {title && <h2>{title}</h2>}
      <div className="row wrap">
        <button type="button" className="chip" onClick={() => preset(2200, 160)}>Yassine's plan: 2,200 kcal · 160 g</button>
        <button type="button" className="chip" onClick={() => preset(1600, 110)}>Hiba's plan: 1,600 kcal · 110 g</button>
      </div>
      <label>Name<input value={f.display_name} maxLength={30} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></label>
      <div className="grid2">
        <label>Calories / day<input type="number" inputMode="numeric" required min={800} max={6000} value={f.kcal_target} onChange={(e) => setF({ ...f, kcal_target: e.target.value })} /></label>
        <label>Protein g / day<input type="number" inputMode="numeric" required min={20} max={400} value={f.protein_target} onChange={(e) => setF({ ...f, protein_target: e.target.value })} /></label>
        <label>Start weight kg<input type="number" inputMode="decimal" step="0.1" min={30} max={300} value={f.start_weight} onChange={(e) => setF({ ...f, start_weight: e.target.value })} /></label>
        <label>Goal weight kg<input type="number" inputMode="decimal" step="0.1" min={30} max={300} value={f.goal_weight} onChange={(e) => setF({ ...f, goal_weight: e.target.value })} /></label>
      </div>
      <button className="pri">Save targets</button>
      {msg && <p className="note">{msg}</p>}
    </form>
  );
}

const PATHS: Record<string, string> = {
  today: "M4 11h16M4 11a8 8 0 0 0 16 0M12 3v3M8 4.5l1 2M16 4.5l-1 2",
  progress: "M4 19h16M6 16l4-5 3 3 5-7",
  shop: "M5 7h14l-1.5 11h-11L5 7zM9 7a3 3 0 0 1 6 0",
  meds: "M8.5 15.5l7-7a3.5 3.5 0 0 1 5 5l-7 7a3.5 3.5 0 0 1-5-5zM12 12l5 5",
  activity: "M5 6h14M5 12h14M5 18h9",
};
function Icon({ k }: { k: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[k]} />
    </svg>
  );
}
