// Dieter service worker: shows push notifications and handles "Mark as taken".
const FN = "https://htvshbltejojywudgrgw.supabase.co/functions/v1/dieter-push";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(
    self.registration.showNotification(d.title || "Dieter", {
      body: d.body || "",
      icon: "/icon-192.png",
      badge: "/badge.png",
      tag: d.tag,
      renotify: !!d.renotify,
      requireInteraction: !!d.requireInteraction,
      actions: d.actions || [],
      vibrate: d.urgent ? [500, 150, 500, 150, 500, 150, 800, 300, 500, 150, 500] : d.requireInteraction ? [300, 120, 300, 120, 600] : [150, 80, 150],
      silent: false,
      data: { url: d.url || "/", take: d.take || null },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  const n = e.notification;
  n.close();
  if (e.action === "taken" && n.data && n.data.take) {
    e.waitUntil(
      fetch(FN, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(Array.isArray(n.data.take) ? { type: "take", doses: n.data.take } : { type: "take", ...n.data.take }) })
        .then((r) => self.registration.showNotification(r.ok ? "Marked as taken" : "Couldn't mark it", {
          body: r.ok ? "Logged. Your partner can see it too." : "Open Dieter and tick it on the Meds tab.",
          icon: "/icon-192.png", badge: "/badge.png", tag: "take-result",
        }))
        .catch(() => {}),
    );
    return;
  }
  const url = (n.data && n.data.url) || "/";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      for (const c of cs) {
        if ("focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); }
      }
      return self.clients.openWindow(url);
    }),
  );
});
