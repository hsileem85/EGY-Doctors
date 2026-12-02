/* EGY Doctors — Service Worker for Push Notifications */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let data = {};
  try { data = event.data.json(); } catch { data = { title: "EGY Doctors", body: event.data.text() }; }

  const { title = "EGY Doctors", body = "", icon = "/favicon.svg", url = "/" } = data;
  const appointmentId = data.data?.kind === "review_request" ? data.data.appointmentId : null;
  const tag = data.tag || (appointmentId ? `review-request-${appointmentId}` : undefined);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge: "/favicon.svg",
      tag,
      data: { url, ...data.data },
      vibrate: [200, 100, 200],
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
