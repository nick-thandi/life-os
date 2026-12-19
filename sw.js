// Life OS service worker: shows notifications sent by the brain and opens the app when one is tapped.
// It deliberately caches no pages, so the app is always the latest version.
// It also receives things shared to Life OS from another app on an Android phone (a text, a WhatsApp message, a screenshot):
// they are held on the phone only, for the Chat page to pick up, and are never sent anywhere from here.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Life OS", { body: d.body || "", icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url: d.url || "./" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { if ("focus" in c) { try { await c.navigate(url); } catch (_) { /* stay where it is */ } return c.focus(); } }
    return self.clients.openWindow(url);
  })());
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "POST" || !new URL(e.request.url).pathname.endsWith("/share-target")) return;
  e.respondWith((async () => {
    try {
      const f = await e.request.formData();
      const parts = [];
      for (const k of ["title", "text", "url"]) { const v = f.get(k); if (typeof v === "string" && v.trim() && !parts.some((p) => p.includes(v.trim()))) parts.push(v.trim()); }
      const text = parts.join("\n").slice(0, 4000);
      const img = f.getAll("image").find((x) => x && typeof x !== "string" && x.size && /^image\//.test(x.type));
      const box = await caches.open("lifeos-shared");
      await box.delete("shared-text"); await box.delete("shared-image");
      if (text) await box.put("shared-text", new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } }));
      if (img) await box.put("shared-image", new Response(img, { headers: { "Content-Type": img.type } }));
    } catch (_) { /* nothing kept; Chat opens empty */ }
    return Response.redirect(new URL("assistant.html", self.registration.scope).href, 303);
  })());
});
