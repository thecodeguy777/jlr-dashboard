/// <reference lib="webworker" />
// RenewCo driver PWA service worker.
//
// Built by vite-plugin-pwa with the `injectManifest` strategy: Workbox owns
// precaching (every hashed /assets/*.js + *.css of the build) and the SPA
// navigation fallback, so a cold start with no signal still boots the app.
// The only hand-written logic left is the notification click handling that
// usePWANotifications.js actually depends on.

import { clientsClaim } from 'workbox-core'
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

// registerType is 'autoUpdate': take over immediately so a fresh deploy never
// leaves cached HTML pointing at asset hashes that no longer exist.
self.skipWaiting()
clientsClaim()

// Precache manifest injected at build time (index.html + hashed assets).
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// SPA routing: serve the precached index.html for every navigation so
// /driver, /login and deep links work offline. Anything that looks like a
// file request falls through to the network / precache instead.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), {
    denylist: [/^\/_/, /\/[^/?]+\.[^/]+$/]
  })
)

// Supabase (REST + auth + realtime) is deliberately NOT routed here: those
// requests must always go to the network and fail fast when offline, which is
// what lets useSyncManager fall back to its local queue.

// Notification taps. usePWANotifications.js shows notifications through
// registration.showNotification(); without this handler a tap does nothing.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  if (event.action === 'dismiss') return

  const urlToOpen = event.notification.data?.url || '/driver'

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        // Focus the app if it is already open
        for (const client of clientList) {
          if (client.url.includes(urlToOpen) && 'focus' in client) {
            return client.focus()
          }
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(urlToOpen)
        }
      })
  )
})
