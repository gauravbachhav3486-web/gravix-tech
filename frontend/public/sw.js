const CACHE_NAME = 'grx-app-shell-v1'
const OFFLINE_FALLBACK_URL = '/index.html'

const APP_SHELL_ASSETS = new Set([
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
])

const isAppShellRequest = (pathname) =>
  APP_SHELL_ASSETS.has(pathname) || pathname.startsWith('/assets/')

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll([
          '/',
          '/index.html',
          '/manifest.webmanifest',
          '/favicon.svg',
          '/icon-192.png',
          '/icon-512.png',
        ])
      )
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .delete('gravix-offline-v1')
      .then(() => caches.delete(CACHE_NAME))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  if (request.method !== 'GET') return
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const cache = caches.open(CACHE_NAME)
            cache.put('/index.html', response.clone())
          }
          return response
        })
        .catch(() =>
          caches.match(OFFLINE_FALLBACK_URL).then((fallback) => fallback || Response.error())
        )
    )
    return
  }

  if (!isAppShellRequest(url.pathname)) return

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached

      return fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const cache = caches.open(CACHE_NAME)
            cache.put(request, response.clone())
          }
          return response
        })
        .catch(() => caches.match(OFFLINE_FALLBACK_URL).then((fallback) => fallback || Response.error()))
    })
  )
})
