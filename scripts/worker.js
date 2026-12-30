const root = self.registration.scope
const prefix = 'aetherhand:' + new URL(root).pathname + ':'
const current = prefix + manifest.version
const url = (name) => new URL(name, root).href
// On the first miss for a new hash, revalidate the stable URL with the
// server. Otherwise the HTTP cache can supply a previous model version.
// Models and runtimes are stored by content. An update of the app itself
// must not make a phone download tens of megabytes again.
const stores = new Map(
  Object.entries(manifest.hashes).map(([name, hash]) => [url(name), prefix + 'file:' + hash]),
)
const storeOf = (path) => caches.open(stores.get(path) ?? current)
const kept = new Set([current, ...stores.values()])
const resources = new Set([...manifest.shell, ...manifest.tracking, ...manifest.spatial].map(url))

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(current)
      await cache.addAll(manifest.shell.map((name) => new Request(url(name), { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && !kept.has(name)) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (e) => {
  if (e.data !== 'cache-tracking') return
  e.waitUntil(
    (async () => {
      for (const path of manifest.tracking.map(url)) {
        const cache = await storeOf(path)
        if (!(await cache.match(path))) await cache.add(new Request(path, { cache: 'no-cache' }))
      }
    })().catch(() => e.source?.postMessage('offline-unavailable')),
  )
})

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return
  const requested = new URL(e.request.url)
  requested.search = ''
  const path = requested.href === root ? url('index.html') : requested.href
  if (!resources.has(path)) return
  e.respondWith(
    (async () => {
      const cache = await storeOf(path)
      const hit = await cache.match(path)
      if (hit) return hit
      if (!stores.has(path)) return fetch(e.request)
      const response = await fetch(e.request, { cache: 'no-cache' })
      // Only cache inference files on demand. Most are already stored by
      // the time the first successful hand detection requests offline use.
      if (response.ok && response.status !== 206) {
        e.waitUntil(cache.put(path, response.clone()).catch(() => {}))
      }
      return response
    })(),
  )
})
