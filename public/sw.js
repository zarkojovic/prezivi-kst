// prvo mreža (uvek najnovija verzija), bez interneta iz keša
const C = 'kst-ekipa-0101', S = 'pesme-kst', F = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('kst-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return; const nav = e.request.mode === 'navigate', key = nav ? './' : e.request;
  if (u.pathname.endsWith('.mp3')) { e.respondWith(caches.open(S).then(c => c.match(e.request).then(m => m || fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(c.keys().then(l => Promise.all(l.filter(x => new URL(x.url).pathname === u.pathname).map(x => c.delete(x)))).then(() => c.put(e.request, k))); } return r; })))); return; }
  e.respondWith(fetch(e.request, nav ? { cache: 'no-cache' } : {}).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then(c => c.put(key, k))); } return r; }).catch(() => caches.match(key).then(r => r || Response.error())));
});
