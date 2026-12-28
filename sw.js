// Service worker do app do externo.
// - Guarda o app no aparelho (cache com a versão no nome; ao trocar a versão, apaga os caches antigos).
// - Chamadas à API (POST /api ou o Apps Script) vão SEMPRE pela rede: nunca entram no cache.
// - Ao mudar qualquer arquivo do app, mudar CACHE aqui e VERSAO no config.js.
const CACHE = 'cdt-externo-v0.8.6';
const ARQUIVOS = [
  './', 'index.html', 'app.css', 'app.js', 'estado.js', 'telas.js', 'api.js', 'db.js', 'util.js', 'icones.js',
  'config.js', 'demo.js', 'lider.js', 'lider-demo.js', 'lider.css', 'ruas.js', 'endereco.js', 'ruas.json', 'manifest.webmanifest', 'icone.svg', 'icone-192.png', 'icone-512.png',
  // v0.5: ponte com o APK, mapa do líder e Leaflet 1.9.4 guardado no app (sem CDN)
  'nativo.js', 'mapa.js', 'portas.js', 'portas-tela.js', 'qr.js', 'ordem.js', 'retorno.js', 'regularizacao.js', 'pix.js', 'comprovante.js', 'consultas.js', 'guardado.js',
  // v0.6 (14.11): Mapeamento do líder, Ruas do dia e o Excel feito no app
  'mapeamento.js', 'mapeamento-demo.js', 'mapeamento.css', 'xlsx.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png', 'vendor/leaflet/images/marker-icon.png',
  'vendor/leaflet/images/marker-icon-2x.png', 'vendor/leaflet/images/marker-shadow.png',
  // v0.8.3 (18): Minhas vendas, teclado e fim da rolagem
  'vendas.js', 'teclado.js', 'elastico.js',
  // v0.8.4 (19): rota com horários, paradas e velocidade
  'rota.js',
  // v0.8.5 (20): contorno da nossa região
  'regiao.js',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' = busca no servidor, sem passar pelo cache HTTP do navegador (o GitHub Pages manda max-age=600):
  // sem isso, publicar duas versões em menos de 10 min podia guardar um arquivo velho dentro do cache novo.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith('cdt-externo-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // POST da API: rede, sem cache
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;        // Apps Script e outros sites: rede
  if (url.pathname.startsWith('/api')) return;            // API do teste local: rede
  if (req.mode === 'navigate') {
    // Abrir o app sem internet: devolve o index.html guardado.
    e.respondWith(caches.match('index.html').then((r) => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});

// Toque na notificação de retorno: abre o app na ficha do lead.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = e.notification.data && e.notification.data.lead_id;
  e.waitUntil((async () => {
    const lista = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of lista) {
      if ('focus' in c) { await c.focus(); if (id) c.postMessage({ abrir_lead: id }); return; }
    }
    if (self.clients.openWindow) await self.clients.openWindow(id ? `index.html#lead/${encodeURIComponent(id)}` : 'index.html');
  })());
});
