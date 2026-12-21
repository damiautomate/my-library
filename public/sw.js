// Self-cleaning Service Worker uninstaller.
// Clears legacy caches and unregisters itself so all page navigations and
// Next.js assets go straight to the network without SW interception or ERR_FAILED errors.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      } catch {}
      try {
        await self.registration.unregister();
      } catch {}
    })(),
  );
});
