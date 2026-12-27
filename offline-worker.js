// Vite supplies the version and static file list. Board data stays in IndexedDB.
/* global self, assets, version, caches, fetch */
const prefix="sketchspark-shell-";
const cacheName=prefix+version;
const paths=new Set(assets);

self.addEventListener("install",event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(assets)));
});
self.addEventListener("activate",event=>{
  event.waitUntil(asyncActivate());
});
async function asyncActivate(){
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key)));
  await self.clients.claim();
}
self.addEventListener("fetch",event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=="GET" || url.origin!==self.location.origin || url.search || !paths.has(url.pathname))return;
  if(url.pathname==="/"){
    if(request.mode==="navigate")event.respondWith(fetch(request).catch(()=>caches.match("/",{cacheName})));
    return;
  }
  event.respondWith(caches.match(request,{cacheName}).then(hit=>hit||fetch(request)));
});
