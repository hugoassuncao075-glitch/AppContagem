/* Service worker: guarda os arquivos do app para funcionar sem internet. */
const VERSAO = "contagem-v1";
const ARQUIVOS = [
  "./", "./index.html", "./style.css", "./config.js", "./bases.js", "./app.js",
  "./vendor/xlsx.full.min.js", "./manifest.json", "./icons/icon-192.png", "./icons/icon-512.png"
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  // rede primeiro (pega atualizações), cache se estiver sem internet
  e.respondWith(
    fetch(e.request).then(r => {
      const copia = r.clone();
      if (r.ok && new URL(e.request.url).origin === location.origin) caches.open(VERSAO).then(c => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("./index.html")))
  );
});
