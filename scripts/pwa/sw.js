/* Service worker do Tesourinha Beauty (gerado no build por scripts/pwa/apply.mjs).
 * Regras:
 *  - Só cuida de pedidos GET do próprio site e dentro do escopo deste app.
 *  - Supabase (login, API, fotos) é outro domínio: nunca passa pelo cache.
 *  - Páginas: rede primeiro; sem internet, usa a última versão salva ou a página offline.
 *  - Arquivos estáticos (JS, CSS, fontes, imagens): cache primeiro, atualizando em segundo plano.
 */
const VERSION = '__VERSION__'
const SCOPE = '__SCOPE__' // ex.: /app/
const CACHE = `tesourinha-${SCOPE.replace(/\W/g, '') || 'root'}-${VERSION}`
const SHELL = SCOPE + 'index.html'
const OFFLINE = SCOPE + 'offline.html'
// Essenciais (se falharem, a instalação falha) e arquivos do app (JS, CSS, imagens, fonte de ícones)
// baixados já na instalação, para todas as telas abrirem mesmo sem internet.
const CORE = [SHELL, OFFLINE, SCOPE + 'manifest.webmanifest', ...__ICONS__]
const FILES = __FILES__

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        await cache.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))
        await Promise.allSettled(FILES.map((u) => cache.add(u)))
      })
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  const prefix = CACHE.slice(0, CACHE.lastIndexOf('-') + 1)
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(prefix) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

const isStatic = (path) =>
  path.includes('/_expo/static/') ||
  path.includes('/assets/') ||
  path.includes('/icons/') ||
  /\.(?:js|css|woff2?|ttf|otf|png|jpe?g|gif|svg|webp|ico)$/.test(path)

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // Supabase e demais serviços externos: direto na rede
  if (!url.pathname.startsWith(SCOPE)) return
  if (url.pathname.endsWith('/sw.js')) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(SHELL, copy))
          }
          return res
        })
        .catch(async () => (await caches.match(SHELL)) || (await caches.match(OFFLINE)) || Response.error()),
    )
    return
  }

  if (isStatic(url.pathname)) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(req)
        const network = fetch(req)
          .then((res) => {
            if (res.ok && res.type === 'basic') cache.put(req, res.clone())
            return res
          })
          .catch(() => cached)
        return cached || network
      }),
    )
  }
})

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting()
})
