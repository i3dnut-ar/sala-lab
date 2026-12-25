/* =========================================================
   i3dNut SALA — Service Worker v13
   - La app se guarda en el teléfono: abre sin señal (Modo Avión).
   - Supabase (subidas, links, audios en la nube, pagos con Mercado Pago): SIEMPRE por la red
     (NetworkOnly). Nunca se guarda en caché ni bloquea el modo offline.
   - config.js y ventas.js → NetworkFirst: con señal baja lo último que editaste en GitHub
     (claves, precio en pesos, link de Mercado Pago, WhatsApp); sin señal usa la copia
     guardada, así la app abre igual 100% offline.
   Para publicar una versión nueva, cambiá el número de CACHE.
   ========================================================= */
const CACHE = 'i3dnut-sala-lab-v10';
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
  './privacidad.html',
  './studio/index.html'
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

// Activación: limpia únicamente cachés de SALA LAB (no afecta otras apps del mismo dominio).
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('i3dnut-sala-lab-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // 1) Supabase u otro dominio externo → NetworkOnly (el SW no intercepta nada)
  if (url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in')) return;
  if (url.origin !== self.location.origin) return;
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

  // 3) Navegación → red primero y caché como respaldo offline.
  // Evita que una versión vieja de index.html deje todos los controles desactualizados.
  if (req.mode === 'navigate') {
    // Cada documento conserva su propia URL: la navegación del iframe Studio
    // nunca debe sobrescribir la copia offline de la pantalla principal.
    const requestUrl = new URL(req.url);
    const cacheKey = requestUrl.pathname.endsWith('/studio/index.html')
      ? './studio/index.html'
      : requestUrl.pathname.endsWith('/sala-lab/') || requestUrl.pathname.endsWith('/sala-lab/index.html')
        ? './index.html'
        : req;
    event.respondWith(
      fetch(req, { cache: 'no-store' }).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(cacheKey, res.clone()));
        return res;
      }).catch(async () => {
        const cached = await caches.match(cacheKey, { ignoreSearch: true });
        if (cached) return cached;
        if (cacheKey !== './index.html') return caches.match('./index.html', { ignoreSearch: true });
        return Response.error();
      })
    );
    return;
  }

  // 4) Recursos estáticos → caché primero; red y almacenamiento si aún no existen.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => Response.error());
    })
  );
});
