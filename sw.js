/* i3dNut SALA LAB — Service Worker v20
 * Estrategia única y defensiva: red primero, caché como respaldo.
 * Ninguna ruta de respondWith puede devolver null/undefined.
 */
const CACHE = 'i3dnut-sala-lab-v20';
const ASSETS = [
  './', './index.html', './config.js', './ventas.js',
  './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './apple-touch-icon.png', './logo-sala.png', './privacidad.html',
  './studio/index.html'
];
const OPTIONAL = new Set(['./config.js', './ventas.js', './privacidad.html']);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(ASSETS.map(async (url) => {
      try {
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (response && response.ok) await cache.put(url, response);
        else if (!OPTIONAL.has(url)) throw new Error('No se pudo precargar ' + url);
      } catch (error) {
        if (!OPTIONAL.has(url)) throw error;
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith('i3dnut-sala-lab-') && key !== CACHE)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
    // Forzar recarga de las PWA abiertas con HTML/JS anterior al despliegue.
    // No toca localStorage ni IndexedDB: conserva códigos PRO y ensayos locales.
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(windows.map(async (client) => {
      try {
        const target = new URL(client.url);
        if (target.origin !== self.location.origin || !target.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
        target.searchParams.set('sala_sw', '20');
        await client.navigate(target.href);
      } catch (_) {}
    }));
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const copy = response.clone();
        await cache.put(request, copy).catch(() => undefined);
      }
      if (response instanceof Response) return response;
      throw new Error('La red no devolvió una respuesta válida');
    } catch (error) {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached instanceof Response) return cached;
      if (request.mode === 'navigate') {
        const home = await cache.match('./index.html');
        if (home instanceof Response) return home;
      }
      return new Response(
        request.mode === 'navigate'
          ? 'No se pudo cargar SALA. Comprobá tu conexión e intentá nuevamente.'
          : 'Recurso no disponible sin conexión.',
        { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }
      );
    }
  })());
});
