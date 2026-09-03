const CACHE="residentview-pwa-v4";
const ASSETS=["/","/index.html","/app.css?v=4","/app.js?v=4","/record-format.js?v=4","/mobile-vitals.js?v=3","/manifest.webmanifest","/icon.svg","/vendor/jsQR.js?v=2"];
self.addEventListener("install",event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{if(event.request.method!=="GET"||new URL(event.request.url).pathname.startsWith("/v1/"))return;event.respondWith(fetch(event.request).then(response=>{const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy));return response}).catch(()=>caches.match(event.request).then(value=>value||caches.match("/index.html"))))});
