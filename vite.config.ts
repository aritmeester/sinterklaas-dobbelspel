import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const base = process.env.APP_BASE ?? '/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      manifest: {
        lang: 'nl',
        id: base,
        name: 'Sinterklaas Dobbelspel',
        short_name: 'Dobbelspel',
        description: 'Drie feestelijke dobbelrondes voor pakjesavond.',
        theme_color: '#111729',
        background_color: '#111729',
        display: 'standalone',
        scope: base,
        start_url: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,webp,webmanifest}'],
        navigateFallback: base + 'index.html',
        clientsClaim: false,
        skipWaiting: false,
      },
    }),
  ],
})
