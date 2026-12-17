import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };
// Versión de la app instalada (PC y Android): solo sube cuando cambia su código, no con cada cambio web
import appPkg from './desktop/package.json' with { type: 'json' };
import changelog from './src/changelog.json' with { type: 'json' };
import { existsSync, readFileSync } from 'node:fs';

// Actualización pequeña del PC (solo el código de la app): la prepara scripts/pack-asar.mjs
const asarInfo = (() => {
  const f = new URL('./desktop/app-asar.json', import.meta.url);
  if (!existsSync(f)) return undefined;
  const a = JSON.parse(readFileSync(f, 'utf8')) as { version: string; electron: string; sha256: string; size: number };
  if (a.version !== appPkg.version) return undefined; // de otra versión: mejor el instalador completo
  return { ...a, url: `https://github.com/alegon-cpu/onda-spotify/releases/download/v${a.version}/Onda-app.asar.gz` };
})();

// /version.json: la versión publicada y sus novedades. La app la mira para saber si hay que actualizar.
const versionFile = (): Plugin => {
  // app: dónde están el .apk y el instalador de PC de esta versión (GitHub Releases), para que al
  // actualizar se instale también la app y no solo la web
  const REL = 'https://github.com/alegon-cpu/onda-spotify/releases/latest/download/';
  const body = () =>
    JSON.stringify({
      version: pkg.version,
      notes: changelog.find((c) => c.version === pkg.version)?.notes ?? [],
      app: { version: appPkg.version, apk: REL + 'Onda.apk', exe: REL + 'Onda-Setup.exe', ...(asarInfo ? { asar: asarInfo } : {}) },
    });
  return {
    name: 'onda-version',
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('content-type', 'application/json');
        res.setHeader('cache-control', 'no-store');
        res.end(body());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: body() });
    },
  };
};

// Servicios externos que NUNCA deben pasar por la caché del service worker.
const EXTERNAL = /^https:\/\/([\w-]+\.)*(googleapis\.com|youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|deezer\.com|dzcdn\.net)\//;

// En local, las funciones de /api funcionan igual que en Vercel.
const devApi = (): Plugin => ({
  name: 'onda-dev-api',
  configureServer(server) {
    for (const name of ['spotify', 'apple', 'expand', 'yt']) {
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
    versionFile(),
    VitePWA({
      registerType: 'prompt',
      // lo registra UpdatePrompt (no en la app de Android, que siempre carga lo último)
      injectRegister: false,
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
