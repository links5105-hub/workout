const SHELL='shell-v1',VID='videos-v1';
const FILES=['./','./index.html','./manifest.webmanifest','./icons/192.png','./icons/512.png','./icons/180.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==SHELL&&k!==VID).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
async function rangeFrom(res,range){
  const buf=await res.arrayBuffer(),n=buf.byteLength;
  const m=/bytes=(\d*)-(\d*)/.exec(range||'');let s=m&&m[1]?+m[1]:0,e=m&&m[2]?+m[2]:n-1;
  if(m&&!m[1]&&m[2]){s=n-(+m[2]);e=n-1}
  return new Response(buf.slice(s,e+1),{status:206,headers:{'Content-Type':'video/mp4','Content-Range':`bytes ${s}-${e}/${n}`,'Content-Length':String(e-s+1),'Accept-Ranges':'bytes'}});
}
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
  if(u.pathname.includes('/v/')){
    e.respondWith(caches.open(VID).then(c=>c.match(u.pathname)).then(r=>{
      if(!r)return fetch(e.request);
      const range=e.request.headers.get('range');return range?rangeFrom(r,range):r}));
    return;
  }
  // 頁面：先用網路拿最新版，離線時用快取
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const cp=r.clone();caches.open(SHELL).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./index.html'))));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window'}).then(cs=>cs.length?cs[0].focus():self.clients.openWindow('./')))});
