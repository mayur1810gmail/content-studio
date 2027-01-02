// Content Studio service worker: makes the app installable, keeps a copy of the
// page shell for when the laptop is briefly unreachable, and shows push notifications.
// API calls are never cached (your data always comes live from the laptop).
const SHELL = "cs-shell-v1";

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(["/", "/manifest.webmanifest", "/icons/icon-192.png"]))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate")
    e.respondWith(
      fetch(e.request).catch(() =>
        caches.match("/").then((r) => r || new Response("Content Studio is offline.", { status: 503 })),
      ),
    );
});

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {}
  e.waitUntil(
    self.registration.showNotification(d.title || "Content Studio", {
      body: d.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { link: typeof d.link === "string" && d.link.startsWith("#") ? d.link : "#today" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = `/${(e.notification.data && e.notification.data.link) || "#today"}`;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list)
        if ("focus" in c) {
          c.navigate(target).catch(() => {});
          return c.focus();
        }
      return self.clients.openWindow(target);
    }),
  );
});
