/* =========================================================
   i3dNut SALA — Service Worker v7
   - La app se guarda en el teléfono: abre sin señal (Modo Avión).
   - Supabase (subidas, links, audios en la nube, pagos con Mercado Pago): SIEMPRE por la red
     (NetworkOnly). Nunca se guarda en caché ni bloquea el modo offline.
   - config.js y ventas.js → NetworkFirst: con señal baja lo último que editaste en GitHub
     (claves, precio en pesos, link de Mercado Pago, WhatsApp); sin señal usa la copia
     guardada, así la app abre igual 100% offline.
   Para publicar una versión nueva, cambiá el número de CACHE.
   ========================================================= */
const CACHE = 'i3dnut-sala-lab-v8';
const ASSETS = [
  './',
  './index.html',
  './config.js',
  './ventas.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './logo-sala.png',
  './privacidad.html'
];

// Instalación: descarga TODOS los archivos frescos (sin la caché vieja del navegador)
// (config.js y ventas.js son opcionales: si falta alguno, la app igual queda instalada offline)
const OPCIONALES = ['./config.js', './ventas.js', './privacidad.html'];
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(ASSETS.map((url) =>
        c.add(new Request(url, { cache: 'reload' })).catch((err) => {
          if (!OPCIONALES.includes(url)) throw err;          // los archivos de la app sí son obligatorios
        })
      )))
      .then(() => self.skipWaiting())
  );
});

// Activación: borra las cachés anteriores y toma el control de inmediato
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // 1) Supabase u otro dominio externo → NetworkOnly (el SW no intercepta nada)
  if (url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in')) return;
  if (url.origin !== self.location.origin) return;
  // Studio LAB se sirve siempre desde red para evitar que Safari/SW reutilice módulos JS antiguos.
  if (url.pathname.includes('/studio/')) return;
  if (req.method !== 'GET') return;

  // 2) config.js / ventas.js → red primero, caché si no hay señal
  const editable = ['/config.js', '/ventas.js', '/manifest.webmanifest'].find((f) => url.pathname.endsWith(f));
  if (editable) {
    const key = '.' + editable;
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
          return res;
        })
        .catch(() => caches.match(key))
    );
    return;
  }

  // 3) Todo lo demás → caché primero (offline-first). Los links ?ensayo=ID abren el mismo index.html.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    })
  );
});


/* Notificaciones Push: el servidor sólo registra el dispositivo creador del ensayo. */
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_e) {}
  const title = typeof payload.title === 'string' ? payload.title : 'i3dNut SALA';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : 'Tu ensayo está próximo a vencer.',
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: typeof payload.tag === 'string' ? payload.tag : 'sala-expiry',
    renotify: false,
    data: { url: typeof payload.url === 'string' ? payload.url : './' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(
    event.notification.data && event.notification.data.url || './',
    self.registration.scope
  ).href;
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clientsList) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        await client.focus();
        if ('navigate' in client && client.url !== target) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
