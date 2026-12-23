/* Al Mukmin Therapy — service worker.
   Halaman sentiasa diambil dari internet dahulu (supaya update terus nampak);
   salinan simpanan hanya digunakan bila tiada internet. Google Sheet tidak disimpan. */
const CACHE = "almukmin-v2";
const SHELL = ["/", "/manifest.webmanifest", "/admin.webmanifest", "/icons/icon-192.png", "/icons/admin-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;   // Google Sheet, fon: terus ke internet
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put("/", copy)); return res;
    }).catch(() => caches.match("/")));
    return;
  }
  // Fail lain (admin.js, ikon): ambil dari internet dahulu, guna simpanan bila offline
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req)));
});
