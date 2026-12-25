/* Demo-mode stand-in for the Supabase client (VITE_DEMO=1). In-memory data, used only for
   local UI testing and screenshots. Never bundled into the production build's code path. */
type Row = Record<string, unknown>;
const Y = "u-yassine", H = "u-hiba", HH = "hh-1";
const d = (off: number) => { const x = new Date(); x.setDate(x.getDate() + off); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const now = new Date().toISOString();
const db: Record<string, Row[]> = {
  dieter_profiles: [
    { user_id: Y, household_id: HH, display_name: "Yassine", kcal_target: 2200, protein_target: 160, start_weight: 84, goal_weight: 78, weigh_start: "06:00:00", weigh_end: "10:00:00", created_at: "1" },
    { user_id: H, household_id: HH, display_name: "Hiba", kcal_target: 1600, protein_target: 110, start_weight: 67, goal_weight: 57, weigh_start: "06:00:00", weigh_end: "10:00:00", created_at: "2" },
  ],
  dieter_households: [{ id: HH, invite_code: "60C8E1D7" }],
  dieter_entries: [
    { id: "e1", user_id: Y, created_by: Y, day: d(0), meal: "breakfast", name: "Greek yoghurt bowl (250 g, berries, oats, honey)", kcal: 370, protein: 28, created_at: now },
    { id: "e2", user_id: Y, created_by: H, day: d(0), meal: "lunch", name: "Chicken and rice bowl", kcal: 550, protein: 48, created_at: now },
    { id: "e3", user_id: Y, created_by: Y, day: d(0), meal: "snacks", name: "Protein shake (water)", kcal: 120, protein: 24, created_at: now },
  ],
  dieter_weights: [-6, -5, -4, -3, -2, -1, 0].map((o, i) => ({ id: "w" + i, user_id: Y, created_by: Y, day: d(o), kg: 84.6 - i * 0.2 + (i % 2) * 0.15 })),
  dieter_activity: [
    { id: 3, actor_id: H, subject_id: Y, action: "added_food", details: "Chicken and rice bowl (550 kcal, 48 g protein) for lunch on Wed 09 Dec", created_at: now },
    { id: 2, actor_id: H, subject_id: H, action: "took_med", details: "Levothyroxine 50 mcg at 07:42", created_at: now },
    { id: 1, actor_id: Y, subject_id: Y, action: "added_weight", details: "84.4 kg on Wed 09 Dec", created_at: now },
  ],
  dieter_shopping: [
    { id: "s1", name: "Chicken breast, about 1.2 kg", category: "Halal butcher", checked: true, checked_by: H, added_by: Y, created_at: "1" },
    { id: "s2", name: "Lean beef mince (5%), 500 g", category: "Halal butcher", checked: false, checked_by: null, added_by: Y, created_at: "2" },
    { id: "s3", name: "Spinach, mixed leaves, cucumber, cherry tomatoes", category: "Fruit and veg", checked: false, checked_by: null, added_by: Y, created_at: "3" },
    { id: "s4", name: "0% Greek yoghurt or Skyr, 1 kg", category: "Fridge", checked: false, checked_by: null, added_by: H, created_at: "4" },
  ],
  dieter_meds: [
    { id: "m1", user_id: Y, name: "The Pil", dose: "1", at_time: "08:00:00", active: true, created_at: d(-20) + "T08:00:00Z", kind: "pill_pack", pack_active: 21, pack_break: 7, pack_start: d(-11) },
    { id: "m2", user_id: Y, name: "Iron", dose: "1", at_time: "08:00:00", active: true, created_at: d(-20) + "T08:00:00Z" },
    { id: "m3", user_id: Y, name: "Magnesium", dose: "1", at_time: "23:30:00", active: true, created_at: d(-20) + "T08:00:00Z" },
  ],
  dieter_med_doses: [-11, -10, -9, -7, -6, -5, -4, -2, -1].flatMap((o) => [
    { id: "a" + o, med_id: "m1", user_id: Y, day: d(o), taken_at: d(o) + "T08:10:00Z" },
    { id: "b" + o, med_id: "m2", user_id: Y, day: d(o), taken_at: d(o) + "T09:40:00Z" },
  ]),
  dieter_push_subs: [],
};

function builder(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  let payload: Row | Row[] | null = null;
  let single = false, maybe = false, lim = 0;
  let order: [string, boolean] | null = null;
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return b; },
    gte: (k: string, v: string) => { filters.push((r) => String(r[k]) >= v); return b; },
    in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return b; },
    not: () => b,
    order: (k: string, o?: { ascending?: boolean }) => { order = [k, o?.ascending !== false]; return b; },
    limit: (n: number) => { lim = n; return b; },
    maybeSingle: () => { maybe = true; return b; },
    single: () => { single = true; return b; },
    insert: (p: Row | Row[]) => { op = "insert"; payload = p; return b; },
    upsert: (p: Row | Row[]) => { op = "upsert"; payload = p; return b; },
    update: (p: Row) => { op = "update"; payload = p; return b; },
    delete: () => { op = "delete"; return b; },
    then: (res: (v: { data: unknown; error: null }) => void) => {
      const rows = (db[table] ??= []);
      const match = (r: Row) => filters.every((f) => f(r));
      let data: unknown = null;
      if (op === "select") {
        let out = rows.filter(match);
        if (order) { const [k, asc] = order; out = [...out].sort((a, b2) => (String(a[k]) < String(b2[k]) ? -1 : 1) * (asc ? 1 : -1)); }
        if (lim) out = out.slice(0, lim);
        data = single || maybe ? out[0] ?? null : out;
      } else if (op === "insert" || op === "upsert") {
        const list = Array.isArray(payload) ? payload : [payload!];
        for (const p of list) rows.push({ id: Math.random().toString(36).slice(2), created_at: new Date().toISOString(), taken_at: new Date().toISOString(), ...p });
      } else if (op === "update") rows.filter(match).forEach((r) => Object.assign(r, payload));
      else if (op === "delete") db[table] = rows.filter((r) => !match(r));
      res({ data, error: null });
    },
  };
  return b;
}

export const mockClient = {
  from: (t: string) => builder(t),
  rpc: async (fn: string) => fn === "dieter_push_status" ? ({ data: [{ user_id: Y, devices: 1 }, { user_id: H, devices: 0 }], error: null }) : ({ data: "60C8E1D7", error: null }),
  auth: {
    getSession: async () => ({ data: { session: { user: { id: Y } } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({}),
    signInWithPassword: async () => ({ data: {}, error: null }),
    signUp: async () => ({ data: {}, error: null }),
  },
  channel: () => { const c = { on: () => c, subscribe: () => c }; return c; },
  removeChannel: () => {},
  functions: { invoke: async () => ({ data: { items: [{ name: "2 boiled eggs", kcal: 156, protein: 12, meal: "breakfast", halal_note: "" }, { name: "Brown toast (2 slices)", kcal: 160, protein: 7, meal: "breakfast", halal_note: "Check the bread label for L-cysteine" }], note: "Assumed large eggs, no butter." }, error: null }) },
};
