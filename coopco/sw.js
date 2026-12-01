'use strict';
// No CacheStorage or fetch interceptor: credentials and member data are never
// replayed offline. The installed app opens the same authenticated portal.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
