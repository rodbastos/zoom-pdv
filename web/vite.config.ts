import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['zoom.png'],
      manifest: {
        name: 'Zoom PDV — Aventura Horto',
        short_name: 'Zoom PDV',
        description: 'PDV offline-first da Zoom Aventura',
        lang: 'pt-BR',
        start_url: '/',
        display: 'standalone',
        theme_color: '#fff8ef',
        background_color: '#fff8ef',
        icons: [
          { src: 'zoom-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'zoom-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        ],
      },
      workbox: {
        navigateFallback: 'index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
})
