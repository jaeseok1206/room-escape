// 앱 셸 캐시: 네트워크 우선(항상 최신 파일을 한 벌로) + 오프라인일 때만 캐시.
// GitHub Pages 는 max-age=600 이라 브라우저 HTTP 캐시를 거치면 신·구 파일이 섞일 수 있어
// 설치와 요청 모두 HTTP 캐시를 우회한다. 배포 시 CACHE 버전을 올릴 것.
const CACHE = 'room-escape-v5';
const ASSETS = ['./', 'index.html', 'styles.css', 'app.js', 'store.js', 'ocr.js', 'data/seed.json',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
