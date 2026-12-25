// Vite añade CAOS_BUILD al archivo de producción. No hay estado de partida en estas cachés.
const { version, shell, images } = self.CAOS_BUILD;
const prefix = "olimpiadas-caos-";
const appCache = prefix + "app-" + version;
const artCache = prefix + "art";
const imageKey = path => path + "?v=" + images[path];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    // Solo la interfaz mínima. Las ilustraciones se descargan bajo demanda.
    const cache = await caches.open(appCache);
    await cache.addAll(["/", ...shell].map(path => new Request(path, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith(prefix) && n !== appCache && n !== artCache)
      .map(n => caches.delete(n)));
    const art = await caches.open(artCache);
    const valid = new Set(Object.keys(images).map(imageKey));
    await Promise.all((await art.keys()).map(request => {
      const url = new URL(request.url);
      if (!valid.has(url.pathname + url.search)) return art.delete(request);
    }));
    // No recargar ventanas ni cerrar conexiones. La nueva interfaz entra al navegar.
    await self.clients.claim();
  })());
});

function offline() {
  return new Response('<!doctype html><html lang="es"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<title>Sin conexión · Olimpiadas del Caos</title>' +
    '<style>body{margin:0;min-height:100svh;display:grid;place-items:center;background:#261464;color:white;' +
    'font:700 18px system-ui;text-align:center}main{padding:10%}a{display:inline-block;background:#ffda32;' +
    'color:#24134d;text-decoration:none;padding:14px 22px;border-radius:20px}</style>' +
    '<main><h1>Olimpiadas del Caos</h1><p>Sin conexión — vuelve a conectarte para entrar al estadio</p>' +
    '<a href="/">Reintentar</a></main></html>', { status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

async function navigate(request) {
  try {
    const response = await fetch(request, { cache: "no-store" });
    if (response.status < 500) return response;
  } catch { /* El estadio puede no tener red al abrir la app. */ }
  // Conservar juntos el HTML y sus hashes del último install completo. No mezclar dos despliegues.
  try {
    const cache = await caches.open(appCache);
    const keys = new Set((await cache.keys()).map(r => new URL(r.url).pathname));
    if (shell.every(path => keys.has(path))) return (await cache.match("/")) ?? offline();
  } catch { /* El navegador puede purgar el almacenamiento. */ }
  return offline();
}

async function cacheFirst(event, name, key) {
  let cache;
  try {
    cache = await caches.open(name);
    const hit = await cache.match(key);
    if (hit) return hit;
  } catch { /* La red sigue disponible aunque se deniegue el almacenamiento. */ }
  const response = await fetch(event.request);
  const type = response.headers.get("content-type") || "";
  if (cache && response.status === 200 && !response.redirected && !type.includes("text/html") &&
      (name !== artCache || type.startsWith("image/"))) {
    event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
  }
  return response;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || request.mode === "websocket" || request.headers.has("upgrade") ||
      request.headers.has("range")) return;
  const url = new URL(request.url);
  const path = url.pathname;
  if (url.origin !== self.location.origin || !/^https?:$/.test(url.protocol) ||
      /^\/(?:socket\.io|api|health)(?:\/|$)/i.test(path)) return;
  // Lista positiva: tampoco interceptar futuros endpoints de estado o peticiones de otros orígenes.
  if (request.mode === "navigate" && (path === "/" || path === "/index.html")) {
    event.respondWith(navigate(request));
  } else if (!url.search && Object.hasOwn(images, path)) {
    event.respondWith(cacheFirst(event, artCache, imageKey(path)));
  } else if (!url.search && /^\/assets\/[\w.-]+-[\w-]{8,}\.(?:js|css|woff2)$/.test(path)) {
    event.respondWith(cacheFirst(event, appCache, request));
  }
});
