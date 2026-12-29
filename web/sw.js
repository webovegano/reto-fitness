// Service worker de Reto Fitness (iPhone / web): muestra los avisos push.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: 'Reto Fitness', body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || 'Reto Fitness', {
      body: d.body || '',
      icon: 'icon-192.png',
      badge: 'icon-192.png',
      data: d.data || {},
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const code = e.notification.data && e.notification.data.code;
  const url = self.registration.scope + (code ? '?reto=' + encodeURIComponent(code) : '');
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('navigate' in w) return w.navigate(url).then((c) => c && c.focus());
      }
      return self.clients.openWindow(url);
    }),
  );
});
