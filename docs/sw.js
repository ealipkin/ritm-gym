const prefix='ritm-gym-page-',cacheKey=prefix+'76321d0c02b7';
const indexURL=new URL('index.html',self.registration.scope).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheKey);
 await cache.add(new Request(indexURL,{cache:'reload'}));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==cacheKey).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 if(event.request.mode!=='navigate'||event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(![indexURL,self.registration.scope].includes(url.origin+url.pathname))return;
 event.respondWith((async()=>{
  const cache=await caches.open(cacheKey);
  try{
   const r=await fetch(event.request,{cache:'no-cache'});
   if(r.ok&&!r.redirected&&r.headers.get('Content-Type')?.includes('text/html')){
    await cache.put(indexURL,r.clone());return r;
   }
   return (await cache.match(indexURL))||r;
  }catch{return (await cache.match(indexURL))||Response.error()}
 })());
});
