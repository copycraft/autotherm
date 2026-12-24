// Autotherm Admin service worker: shows push notifications and opens the enquiry
// when one is tapped. Its scope is /at-admin, so the public sites never use it.
// It caches nothing and stores nothing.

const isAdmin = (client) => new URL(client.url).pathname.startsWith("/at-admin");
const adminWindows = async () =>
  (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter(isAdmin);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Unreadable: still show something, iOS drops a subscription that stays silent.
  }
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(data.title || "Autotherm Admin", {
        body: data.body || "",
        icon: "/at-admin-app/icon-192.png",
        badge: "/at-admin-app/badge-96.png",
        tag: data.tag || "autotherm",
        data: { url: data.url || "/at-admin" },
      });
      if (typeof data.badge === "number" && self.navigator.setAppBadge) {
        await self.navigator.setAppBadge(data.badge).catch(() => {});
      }
      for (const client of await adminWindows()) client.postMessage({ type: "refresh" });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/at-admin", self.location.origin);
  event.waitUntil(
    (async () => {
      const [client] = await adminWindows();
      if (!client) return self.clients.openWindow(url.href);
      // A message, not a page load, so a half-written blog post is not lost.
      client.postMessage({ type: "open", id: Number(url.searchParams.get("enquiry")) || null });
      return client.focus();
    })(),
  );
});
