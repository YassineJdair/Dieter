import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { mockClient } from "./mock";
// VITE_DEMO=1 runs the UI on in-memory sample data (local testing only)
export const supabase = (import.meta.env.VITE_DEMO === "1"
  ? mockClient
  : createClient(import.meta.env.VITE_SUPABASE_URL as string, import.meta.env.VITE_SUPABASE_KEY as string)) as unknown as SupabaseClient<any, "public", any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const VAPID = import.meta.env.VITE_VAPID_PUBLIC as string;

export type Profile = { user_id: string; household_id: string | null; display_name: string; kcal_target: number | null; protein_target: number | null; start_weight: number | null; goal_weight: number | null; weigh_start?: string; weigh_end?: string };
export type Entry = { id: string; user_id: string; created_by: string; day: string; meal: string; name: string; kcal: number; protein: number; created_at: string };
export type Weight = { id: string; user_id: string; created_by: string; day: string; kg: number };
export type Activity = { id: number; actor_id: string | null; subject_id: string | null; action: string; details: string; created_at: string };
export type ShopItem = { id: string; name: string; category: string; checked: boolean; checked_by: string | null; added_by: string; created_at: string };
export type Med = { id: string; user_id: string; name: string; dose: string; at_time: string; active: boolean; created_at?: string;
  kind?: "regular" | "pill_pack"; pack_active?: number | null; pack_break?: number | null; pack_start?: string | null };
export type Dose = { id: string; med_id: string; user_id: string; day: string; taken_at: string };

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseDay = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const today = () => ymd(new Date());
export const errMsg = (e: unknown) => (e && typeof e === "object" && "message" in e ? String((e as { message: string }).message) : "Something went wrong");
