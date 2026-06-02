const CACHE_NAME = "voh-ai-v2";

const urlsToCache = [
  "/",
  "/index.html",
  "/style.css",
  "/app.js",
  "/manifest.json",
  "/script.js"
];

// INSTALL
self.addEventListener("install", (event) => {
  console.log("VOH AI Service Worker Installing...");

  self.skipWaiting();

  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log("VOH AI Caching Files");

      return cache.addAll(urlsToCache);
    })
  );
});

// ACTIVATE
self.addEventListener("activate", (event) => {
  console.log("VOH AI Service Worker Activated");

  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            console.log("Deleting old cache:", cache);

            return caches.delete(cache);
          }
        })
      );
    })
  );

  self.clients.claim();
});

// FETCH
self.addEventListener("fetch", (event) => {
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {

      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(event.request)
        .then((networkResponse) => {

          return caches.open(CACHE_NAME).then((cache) => {

            cache.put(event.request, networkResponse.clone());

            return networkResponse;
          });

        })
        .catch(() => {
          console.log("Offline mode active");
        });

    })
  );
});
