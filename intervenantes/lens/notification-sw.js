const CACHE='acj-lens-intervenantes-pwa-v14';
const CACHE_PREFIX='acj-lens-intervenantes-pwa-';
const ASSETS=[
  './index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./pwa.js',
  './icon-acj-192.png','./icon-acj-512.png','./icon-acj-maskable-512.png',
  './note-filter.js','./google-loader.js','./company-switch.js','./role-guard.js','./password-login.js','./requests.js',
  './pointage-local.js','./telegestion-connection.js','./payslips.js','./planning-month.js','./planning-self-month.js',
  './planning-visual.js','./planning-dnd.js','./planning-cancel.js','./planning-replacement.js',
  './planning-swipe.js','./liaison-local.js','./liaison-loader-v2.js','./liaison-fallback.js',
  './liaison-sms.js','./liaison-alerts.js','./liaison-sync.js','./notifications-local.js'
];
const scope=new URL(self.registration.scope);
const publicPaths=new Set(ASSETS.map(path=>new URL(path,scope).pathname));
const shell=new URL('./index.html',scope).href;
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    await cache.addAll(ASSETS.map(path=>new Request(new URL(path,scope),{cache:'reload',credentials:'omit'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  // Only public static assets are cached. APIs, photos, authenticated requests
  // and other applications keep their existing network/storage behavior.
  if(request.method!=='GET'||url.origin!==scope.origin||request.headers.has('Authorization'))return;
  const navigation=request.mode==='navigate'&&(url.pathname===scope.pathname||url.pathname===new URL(shell).pathname);
  if(!navigation&&!publicPaths.has(url.pathname))return;
  const key=navigation?shell:new URL(url.pathname,scope.origin).href;
  event.respondWith((async()=>{
    let cache;try{cache=await caches.open(CACHE);}catch{}
    try{
      const response=await fetch(navigation?new Request(shell,{cache:'no-store',credentials:'omit'}):request);
      if(cache&&response.ok&&!/no-store|private/i.test(response.headers.get('Cache-Control')||'')){try{await cache.put(key,response.clone());}catch{}}
      return response;
    }catch(error){const cached=cache&&await cache.match(key);if(cached)return cached;throw error;}
  })());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { body: event.data ? event.data.text() : '' }; }

  const title = String(payload.title || 'ACJ Services');
  const options = {
    icon: new URL('./icon-acj-192.png', self.registration.scope).href,
    body: String(payload.body || 'Nouvelle alerte terrain.'),
    tag: String(payload.tag || 'acj-terrain-alert'),
    renotify: true,
    requireInteraction: Boolean(payload.requireInteraction ?? true),
    vibrate: [250, 120, 250, 120, 450],
    data: { url: String(payload.url || './') }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification?.data?.url || './', self.location.href).href;
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target);
        return;
      }
    }
    if (clients.openWindow) await clients.openWindow(target);
  })());
});
