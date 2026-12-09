import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

// Aktifkan versi Service Worker terbaru tanpa menunggu semua tab ditutup
self.skipWaiting();
clientsClaim();

// Hapus cache versi lama dan precache semua aset build Vite
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Cache data jadwal & pengumuman Supabase (GET) untuk akses offline sementara
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    url.hostname.endsWith('supabase.co') &&
    url.pathname.includes('/rest/v1/'),
  new NetworkFirst({
    cacheName: 'supabase-daily-info-cache',
    networkTimeoutSeconds: 4,
    plugins: [
      new ExpirationPlugin({
        maxEntries: 50,
        maxAgeSeconds: 60 * 60 * 24 * 7, // Simpan maksimal 7 hari
      }),
    ],
  })
);

// Tangkap notifikasi Push yang dikirim oleh Supabase Edge Function
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Info Terbaru Sekolah',
    body: 'Ada pembaruan jadwal atau pengumuman baru. Ketuk untuk membaca.',
    url: '/',
    tag: 'school-daily-info',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text();
    }
  }

  const iconUrl = new URL('pwa-192x192.png', self.registration.scope).href;
  const options = {
    body: payload.body,
    icon: iconUrl,
    badge: iconUrl,
    tag: payload.tag,
    renotify: true,
    vibrate: [150, 75, 150],
    data: { url: payload.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(payload.title, options));
});

// Buka atau fokuskan halaman aplikasi saat notifikasi diketuk pengguna
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl = event.notification.data?.url;
  const targetUrl =
    !rawUrl || rawUrl === '/'
      ? self.registration.scope
      : new URL(rawUrl, self.registration.scope).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
            client.focus();
            if ('navigate' in client) return client.navigate(targetUrl);
            return client;
          }
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});