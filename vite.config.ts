import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// Hosts de Spotify que NUNCA deben pasar por la caché del service worker.
const SPOTIFY_HOSTS = /^https:\/\/(api\.spotify\.com|accounts\.spotify\.com|sdk\.scdn\.co)\//;

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173 },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Onda — tu música',
        short_name: 'Onda',
        description: 'Reproductor y mando para tu cuenta de Spotify Premium.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0b0915',
        theme_color: '#120f22',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        // Solo los archivos propios de la app.
        globPatterns: ['**/*.{html,css,js,svg,png,ico,webmanifest}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          // Spotify: siempre red, jamás caché.
          { urlPattern: SPOTIFY_HOSTS, handler: 'NetworkOnly' },
        ],
      },
    }),
  ],
});
