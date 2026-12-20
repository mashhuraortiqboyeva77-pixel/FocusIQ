// Bump this version whenever a file in the offline bundle changes. A new
// worker waits for existing windows to close before retiring their cache.
const version = 'v1';
const scope = self.registration.scope;
const prefix = 'focusiq:' + scope + ':';
const cacheName = prefix + version;
const assets = [
  'index.html','manifest.webmanifest','style.css','mobile.css','insights.css',
  'pwa.js','script.js','insights.js','report.js',
  'lake.png','forest.png','stars.png',
  'assets/icons/icon-192.png','assets/icons/icon-512.png',
  'assets/icons/apple-touch-icon.png','assets/icons/apple-167.png','assets/icons/apple-152.png',
  'assets/audio/credits.html','assets/audio/rain.mp3','assets/audio/storm.mp3',
  'assets/audio/fireplace.mp3','assets/audio/birds.mp3','assets/audio/waves.mp3',
  'assets/audio/coffee-shop.mp3','assets/pdf/jspdf.umd.min.js','assets/pdf/lato.js'
];
const files = new Set(assets.map(path => new URL(path,scope).href));
const home = new URL('index.html',scope).href;

self.addEventListener('install', event => {
  // addAll is atomic. An interrupted or incomplete deployment leaves the
  // previous version in control. Bypass stale HTTP cache entries on upgrade.
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll([...files].map(url => new Request(url,{cache:'reload'})))
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Native audio players can request just a slice of a cached MP3.
async function audioRange(response,range) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return response;
  const file = await response.blob();
  const start = match[1] ? Number(match[1]) : Math.max(0,file.size-Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]),file.size-1) : file.size-1;
  if (start>end) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+file.size}});
  return new Response(file.slice(start,end+1),{status:206,headers:{
    'Content-Range':'bytes '+start+'-'+end+'/'+file.size,
    'Content-Length':String(end-start+1),
    'Content-Type':'audio/mpeg',
    'Accept-Ranges':'bytes'
  }});
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  const key = url.href === scope ? home : url.href;
  // Only serve the known static bundle.
  if (!files.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(key);
    if (cached && key.endsWith('.mp3') && request.headers.has('Range')) {
      return audioRange(cached,request.headers.get('Range'));
    }
    if (cached) return cached;
    const response = await fetch(request);
    if (response.status === 200) {
      try { await cache.put(key,response.clone()); } catch { /* Storage may be full. */ }
    }
    return response;
  })());
});

self.addEventListener('notificationclick',event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window'});
    const app = windows.find(client=>client.url.split('?')[0]===scope || client.url.split('?')[0]===home);
    return app ? app.focus() : self.clients.openWindow(scope);
  })());
});
