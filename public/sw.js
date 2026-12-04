/* Odakoda service worker
 *
 * Gizlilik kuralı: Önbelleğe YALNIZCA sitenin kabuğu alınır (simgeler, çevrimdışı sayfası,
 * sürüm adı değişmeyen statik dosyalar). Odalar, mesajlar, dosyalar, API ve asistan cevapları
 * ASLA önbelleğe alınmaz; 30 dakikada her şey silinir kuralı telefonda da geçerlidir.
 */
const VERSION = "odakoda-v3";
const SHELL = `${VERSION}-shell`;
const STATIC = `${VERSION}-static`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png", "/icons/maskable-512.png", "/manifest.webmanifest"];

// Geliştirme modunda (?dev=1) Next.js dosyaları sürekli değiştiği için statik önbellek kapalı
const DEV = new URL(self.location.href).searchParams.get("dev") === "1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Asla önbelleğe alınmayacak, hatta dokunulmayacak istekler */
const NEVER = [/^\/api\//, /^\/admin/,/^\/socket\.io/, /^\/_next\/webpack-hmr/, /^\/__nextjs/];

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.some((re) => re.test(url.pathname))) return;

  // Sayfa açılışları: her zaman ağdan; bağlantı yoksa çevrimdışı sayfası (oda sayfaları saklanmaz)
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match(OFFLINE_URL)) || new Response("Bağlantı yok", { status: 503 })),
    );
    return;
  }

  // Sürüm adı değişmeyen statik dosyalar: önce önbellek (yalnızca üretim derlemesinde)
  if (!DEV && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // Simgeler: önce önbellek
  if (url.pathname.startsWith("/icons/")) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
  }
});
