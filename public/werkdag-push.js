self.addEventListener("push", (event) => {
  const body = event.data?.json()?.body;
  if (typeof body === "string")
    event.waitUntil(
      self.registration.showNotification("De Vree · Bezichtiging", {
        body,
        silent: true,
      }),
    );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/werkdag"));
});
