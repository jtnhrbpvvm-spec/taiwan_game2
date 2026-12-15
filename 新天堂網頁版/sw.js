// 圖片暫存：作者素材空間（Supabase Storage）的圖片第一次載入後存在瀏覽器，之後直接從暫存讀。
// 本站的網頁、腳本、資料用「先用網路、失敗才用暫存」，更新後馬上看到新內容。
const IMG_CACHE='lineage-wiki-img-v1',SITE_CACHE='lineage-wiki-site-v1';
const STORAGE='https://bzozxhkalyuijsrqkmto.supabase.co/storage/v1/object/public/tianmo-assets/';
self.addEventListener('install',e=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith('lineage-wiki-')&&![IMG_CACHE,SITE_CACHE].includes(k))await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  const req=e.request;if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(req.url.startsWith(STORAGE)){
    e.respondWith((async()=>{
      const cache=await caches.open(IMG_CACHE),hit=await cache.match(req);
      if(hit)return hit;
      const res=await fetch(req);
      if(res.ok||res.type==='opaque')cache.put(req,res.clone()).catch(()=>{});
      return res;
    })());
    return;
  }
  if(url.origin===location.origin){
    e.respondWith((async()=>{
      try{const res=await fetch(req);if(res.ok){const c=await caches.open(SITE_CACHE);c.put(req,res.clone()).catch(()=>{});}return res;}
      catch(err){const hit=await caches.match(req);if(hit)return hit;throw err;}
    })());
  }
});
