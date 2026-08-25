import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

import Icons from 'unplugin-icons/vite'
import IconsResolver from 'unplugin-icons/resolver'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import Inspect from 'vite-plugin-inspect'
import vueDevTools from 'vite-plugin-vue-devtools'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    vue(),
    AutoImport({
      resolvers: [IconsResolver()]
    }),
    Components({
      resolvers: [IconsResolver({
        prefix: 'Icon',
        enabledCollections: ['lucide']
      })]
    }),
    Icons({
      autoInstall: true
    }),
    Inspect(),
    vueDevTools(),
    // Driver PWA: precaches the hashed build output so the app cold-starts
    // offline. Custom SW lives in src/sw.js (notificationclick handling).
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      // Deploys must never strand cached HTML pointing at dead asset hashes.
      registerType: 'autoUpdate',
      // Keep the hand-maintained public/manifest.json + its <link> in index.html
      manifest: false,
      // Plugin injects the registration script into index.html
      injectRegister: 'auto',
      devOptions: {
        enabled: false
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,json,woff,woff2}'],
        // Chart/dashboard chunks are chunky; keep them precached anyway
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024
      }
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    host: '0.0.0.0', // Allow external access
    port: 5173,
    https: false // Set to true when you have SSL certificates
  }
})
