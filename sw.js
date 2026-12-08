/* Chấm công gia đình — sw.js (Service Worker)
   Cache-first cho app shell để mở được offline.
   Không cache request tới Google Apps Script (luôn đi mạng). */
var CACHE = 'chamcong-v1';
var ASSETS = ['index.html', 'style.css', 'app.js', 'manifest.json', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(ASSETS); }).then(function () { return self.skipWaiting(); })
  );
});
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});
self.addEventListener('fetch', function (event) {
  var url = event.request.url;
  if (url.indexOf('script.google') !== -1 || event.request.method !== 'GET') return; // Sheets: luôn đi mạng
  event.respondWith(
    caches.match(event.request).then(function (cached) {
      return cached || fetch(event.request).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
        return res;
      });
    }).catch(function () { return caches.match('index.html'); })
  );
});
