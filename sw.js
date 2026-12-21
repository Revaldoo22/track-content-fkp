// ============================================================
// sw.js â€” Service worker PWA.
//   â€¢ Shell (HTML/CSS/JS/ikon): stale-while-revalidate â†’ buka instan,
//     versi baru diambil di latar belakang.
//   â€¢ Daftar isi folder (Drive API): network-first, cadangan cache â†’
//     folder yang pernah dibuka tetap bisa dilihat saat offline.
//   â€¢ Font Google: cache-first.
//   â€¢ Unduhan file (alt=media) & thumbnail: tidak di-cache (hemat kuota).
//
// SETIAP DEPLOY PERUBAHAN: naikkan VERSION supaya pengguna mendapat
// notifikasi "Versi baru tersedia".
// ============================================================
const VERSION = "arsip-v22";
const SHELL_CACHE = `${VERSION}-shell`;
const DATA_CACHE = "arsip-data";
const FONT_CACHE = "arsip-fonts";
const DATA_MAX = 500;

const SHELL = [
  "./", "./index.html", "./style.css", "./app.js", "./laporan.js", "./data.js",
  "./favicon.svg", "./manifest.webmanifest",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("arsip-v") && k !== SHELL_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => {
  if (e.data === "skipWaiting") self.skipWaiting();
});

async function trim(cacheName, max) {
  const c = await caches.open(cacheName);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

async function staleWhileRevalidate(req, event) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  const fresh = fetch(req).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  if (hit) { event.waitUntil(fresh); return hit; }
  return (await fresh) || Response.error();
}

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) { cache.put(req, res.clone()); trim(cacheName, DATA_MAX); }
    return res;
  } catch {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw new Error("offline");
  }
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") cache.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Navigasi halaman: network-first, cadangan index.html dari cache.
  if (req.mode === "navigate" && url.origin === location.origin) {
    event.respondWith(fetch(req).catch(async () =>
      (await caches.match("./index.html", { ignoreSearch: true })) || Response.error()));
    return;
  }
  if (url.origin === location.origin) {
    event.respondWith(staleWhileRevalidate(req, event));
    return;
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(cacheFirst(req, FONT_CACHE));
    return;
  }
  if (url.hostname === "www.googleapis.com" && url.pathname.startsWith("/drive/v3/files")
      && !url.searchParams.has("alt")) {
    event.respondWith(networkFirst(req, DATA_CACHE));
  }
});
