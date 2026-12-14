self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {   }
  let candidate = new URL("/home", self.location.origin);
  try { candidate = new URL(typeof payload.url === "string" ? payload.url : "/home", self.location.origin); } catch {   }
  const url = candidate.origin === self.location.origin &&
    (candidate.pathname === "/api/push/open" || candidate.pathname === "/home") ? candidate.href : new URL("/home", self.location.origin).href;
  const lang = typeof payload.lang === "string" && /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(payload.lang) ? payload.lang : "ar";
  const dir = payload.dir === "rtl" || payload.dir === "ltr" || payload.dir === "auto" ? payload.dir : (lang.toLowerCase().split("-")[0] === "ar" ? "rtl" : "ltr");
  const english = lang.toLowerCase().split("-")[0] === "en";
  event.waitUntil(self.registration.showNotification(typeof payload.title === "string" && payload.title ? payload.title : (english ? "mktb" : "المكتب"), {
    body: typeof payload.body === "string" && payload.body ? payload.body : (english ? "You have an update in mktb" : "لديك تحديث في المكتب"), icon: "/icon-192.png", badge: "/icon-192.png",
    tag: payload.tag || "mktb-update", dir, lang, data: { url },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL(event.notification.data?.url || "/home", self.location.origin);
    if (url.origin !== self.location.origin) return;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = windows.find(w => new URL(w.url).origin === self.location.origin);
    if (client) { await client.navigate(url.href); await client.focus(); }
    else await self.clients.openWindow(url.href);
  })());
});
