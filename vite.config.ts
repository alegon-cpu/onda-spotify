import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// Servicios externos que NUNCA deben pasar por la caché del service worker.
const EXTERNAL = /^https:\/\/([\w-]+\.)*(googleapis\.com|youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|deezer\.com|dzcdn\.net)\//;

// En local, las funciones de /api funcionan igual que en Vercel.
const devApi = (): Plugin => ({
  name: 'onda-dev-api',
  configureServer(server) {
    for (const name of ['spotify', 'yt']) {
      server.middlewares.use(`/api/${name}`, async (req, res) => {
        const mod = await server.ssrLoadModule(`/api/${name}.ts`);
        const r: Response = await mod.GET(new Request('http://localhost' + ((req as { originalUrl?: string }).originalUrl ?? req.url)));
        res.statusCode = r.status;
        res.setHeader('content-type', 'application/json');
        res.end(await r.text());
      });
    }
  },
});

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173 },
  plugins: [
    react(),
    devApi(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Onda — tu música',
        short_name: 'Onda',
        description: 'Tu música de YouTube con favoritos, listas y tu propio resumen anual.',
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
        globPatterns: ['**/*.{html,css,js,svg,png,ico,webmanifest,woff2}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          // YouTube / Google: siempre red, jamás caché.
          { urlPattern: EXTERNAL, handler: 'NetworkOnly' },
        ],
      },
    }),
  ],
});
