"use strict";

// Retire the earlier site's service worker on the transferred hostnames.
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith("zen-cache-v")).map(key=>caches.delete(key)));
  await self.clients.claim();
  const windows=await self.clients.matchAll({type:"window"});
  await self.registration.unregister();
  await Promise.allSettled(windows.map(client=>client.navigate(client.url)));
})()));
