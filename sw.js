// ============================================
// GPA Calculator PWA — Service Worker
// Offline support with network-first strategy
// ============================================

const CACHE_NAME = 'gpa-calc-v18';
const ASSETS = [
    './',
    './index.html',
    './style.css',
    './app.js',
    './transcript.js',
    './tour.js',
    './manifest.json',
    './icons/icon-192.png',
    './icons/icon-512.png'
];

// Install — cache all assets and activate immediately
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

// Activate — clean ALL old caches and take control
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then(keys => {
            return Promise.all(
                keys.filter(key => key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            );
        }).then(() => self.clients.claim())
    );
});

// Fetch — network first, fall back to cache (ensures updates arrive)
self.addEventListener('fetch', (event) => {
    // Own files: always ask the server, GitHub Pages lets the browser reuse them for 10 minutes
    const sameOrigin = new URL(event.request.url).origin === self.location.origin;
    event.respondWith(
        fetch(event.request, sameOrigin ? { cache: 'no-cache' } : {})
            .then(response => {
                // Cache successful responses
                if (response.status === 200) {
                    const clone = response.clone();
                    caches.open(CACHE_NAME)
                        .then(cache => cache.put(event.request, clone));
                }
                return response;
            })
            .catch(() => {
                // Offline — serve from cache
                return caches.match(event.request)
                    .then(cached => {
                        if (cached) return cached;
                        // Offline fallback for navigation
                        if (event.request.mode === 'navigate') {
                            return caches.match('./index.html');
                        }
                    });
            })
    );
});
