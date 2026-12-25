// Web Push helpers: state, turning on, and keeping this device's subscription alive.
import { supabase, VAPID } from "./supabase";

export type PushState = "on" | "off" | "denied" | "unsupported" | "ios";

function b64ToU8(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
}
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || !!(navigator as unknown as { standalone?: boolean }).standalone;

export async function registerSW() {
  if (!("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.register("/sw.js");
}

async function saveSub(sub: PushSubscription) {
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const { data } = await supabase.from("dieter_push_subs").select("id").eq("endpoint", j.endpoint).maybeSingle();
  if (data) return;
  await supabase.from("dieter_push_subs").delete().eq("endpoint", j.endpoint);
  const { error } = await supabase.from("dieter_push_subs").insert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
  if (error) throw error;
}

export async function pushState(): Promise<PushState> {
  if (!("Notification" in window) || !("PushManager" in window) || !("serviceWorker" in navigator))
    return isIOS() && !isStandalone() ? "ios" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return "off";
  // the browser has a subscription; make sure the server still has it too
  const { data } = await supabase.from("dieter_push_subs").select("id").eq("endpoint", sub.endpoint).maybeSingle();
  return data ? "on" : "off";
}

/** Ask permission (needs a tap) and subscribe this device. */
export async function enablePush(): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  await registerSW();
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID) }));
  await saveSub(sub);
  reg.showNotification("Notifications are on", { body: "You'll get medication, weigh-in and meal reminders.", icon: "/icon-192.png" });
  return "on";
}

/** Runs on every app open: if permission is already granted, quietly re-subscribe and re-register
 *  this device when the browser or server has dropped it (iOS does this sometimes). */
export async function syncPush() {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted" || !("serviceWorker" in navigator)) return;
    await registerSW();
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID) }));
    await saveSub(sub);
  } catch { /* best effort */ }
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await supabase.from("dieter_push_subs").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
}
