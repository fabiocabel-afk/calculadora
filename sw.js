/* MathTouch — service worker (funciona offline)
 * Versão nova fica "esperando" até a pessoa tocar em "instalar" no aviso do app.
 */
const CACHE = 'calcmao-v2.11.1';
const FILES = ['./', 'index.html', 'app.js', 'historico.js', 'instalar.js', 'captura.js', 'leitura.js', 'model.js', 'recognizer.js', 'mathcore.js', 'editor.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/qr-app.png'];
// versões antigas não sabem mostrar o aviso: nesse caso a troca é automática (só desta vez)
const SEM_AVISO = ['calcmao-v1.0.0', 'calcmao-v1.1.0', 'calcmao-v1.1.1'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))); // busca do servidor, não do cache do navegador
    const ks = await caches.keys();
    if (ks.some(k => SEM_AVISO.includes(k))) await self.skipWaiting();
  })());
});
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'INSTALAR_AGORA') self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(resp => {
    if (resp.ok && new URL(e.request.url).origin === location.origin) { const cp = resp.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
    return resp;
  }).catch(() => caches.match('index.html'))));
});
