// Service worker exclusivo para avisos (push) do app do cliente. Não faz cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  event.waitUntil(
    self.registration.showNotification(d.title || "Entregas.net.br", {
      body: d.body || "Seu pedido foi atualizado.",
      icon: d.icon || "/favicon.png",
      badge: "/favicon.png",
      tag: d.tag,
      renotify: true,
      requireInteraction: true,
      vibrate: [400, 200, 400, 200, 400],
      actions: Array.isArray(d.actions) ? d.actions : [],
      data: { url: d.url || "/portal/pedidos" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const requested = new URL((event.notification.data && event.notification.data.url) || "/portal/pedidos", self.location.origin);
  const allowed = requested.origin === self.location.origin || requested.origin === "https://entregasrj.lovable.app";
  const url = allowed ? requested.href : new URL("/portal/pedidos", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c && new URL(c.url).origin === requested.origin) { c.navigate(url).catch(() => {}); return c.focus(); }
      }
      return self.clients.openWindow(url);
    }),
  );
});
