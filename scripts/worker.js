const root = self.registration.scope
const prefix = 'aetherhand:' + new URL(root).pathname + ':'
const current = prefix + manifest.version
const url = (name) => new URL(name, root).href
const resources = new Set([...manifest.shell, ...manifest.tracking].map(url))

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
        if (name.startsWith(prefix) && name !== current) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (e) => {
  if (e.data !== 'cache-tracking') return
  e.waitUntil(
    (async () => {
      const cache = await caches.open(current)
      const missing = []
      for (const path of manifest.tracking) {
        if (!(await cache.match(url(path)))) missing.push(url(path))
      }
      if (missing.length) await cache.addAll(missing)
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
      const cache = await caches.open(current)
      const hit = await cache.match(path)
      return hit || fetch(e.request)
    })(),
  )
})
