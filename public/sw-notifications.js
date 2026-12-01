/* DeutschFlow Phase 3 — notification handlers for the generated service worker.
 * Loaded via workbox.importScripts so the Workbox SW keeps its precache
 * behaviour while gaining Web Push + notification click handling.
 * https://developer.mozilla.org/docs/Web/API/Service_Worker_API
 */

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'DeutschFlow', message: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'DeutschFlow';
  const body = payload.message || payload.body || 'حان وقت التعلم! افتح درسك اليوم.';
  const deepLink = payload.deepLink || '/#home';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-maskable-512x512.png',
      tag: payload.tag || 'deutschflow-push',
      renotify: true,
      data: { deepLink, kind: payload.kind || 'generic' },
      vibrate: [80, 40, 80],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.deepLink) || '/#home';
  const url = new URL(target, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        try {
          const sameOrigin = new URL(client.url).origin === self.location.origin;
          if (sameOrigin && 'focus' in client) {
            await client.focus();
            if ('navigate' in client && client.url !== url) {
              try {
                await client.navigate(url);
              } catch {
                client.postMessage({ kind: 'navigate', url });
              }
            }
            return;
          }
        } catch {
          /* ignore clients that cannot be focused */
        }
      }
      await self.clients.openWindow(url);
    })()
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  // Ask the app to re-subscribe with the (possibly rotated) keys.
  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        client.postMessage({ kind: 'pushsubscriptionchange' });
      }
    })()
  );
});

// In-app messages (e.g. local scheduled reminders use showNotification directly)
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.kind === 'df-show-notification' && data.payload) {
    const p = data.payload;
    event.waitUntil(
      self.registration.showNotification(p.title || 'DeutschFlow', {
        body: p.message || '',
        icon: '/pwa-192x192.png',
        badge: '/pwa-maskable-512x512.png',
        tag: p.tag || 'deutschflow-reminder',
        renotify: true,
        data: { deepLink: p.deepLink || '/#home', kind: p.kind || 'reminder' },
        vibrate: [80, 40, 80],
      })
    );
  }
});
