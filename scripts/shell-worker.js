// VERSION and SHELL are supplied by the production build. Only exact, local
// app assets are eligible. Never intercept imagery, maps, streams or API keys.
const base = self.registration.scope
const file = name => new URL(name,base).href
const prefix = 'roadframe:' + base + ':'
const cacheName = prefix + VERSION
const assets = new Set(SHELL.map(file))
const index = file('index.html')

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll([...assets].map(url => new Request(url,{cache:'reload',redirect:'error'})))
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key!==cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const r = event.request
  if (r.method!=='GET' || !r.url.startsWith(base)) return
  if (r.mode==='navigate') {
    const url=new URL(r.url)
    url.search=''
    if (url.href!==base && url.href!==index) return
    // Keep the entry current when online. On network failure the cached HTML
    // always points to the matching set of hashed scripts and fonts.
    event.respondWith(fetch(r).catch(async () =>
      (await caches.match(index,{cacheName})) || Response.error()))
  } else if (assets.has(r.url)) {
    event.respondWith((async () => (await caches.match(r.url,{cacheName})) || fetch(r))())
  }
})
