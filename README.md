# Onda

Tu música de YouTube en una app instalable (PWA) para PC, Android e iPhone, con favoritos, listas,
historial y **Tu Onda**: tu propio resumen anual de escuchas.

- **Inicio personalizado**: "Porque escuchas…", tus mixes por artista, Descubrimiento semanal, artistas que te
  pueden gustar, lo último de tus artistas y lo más escuchado. Todo se calcula en tu dispositivo con tu historial.
- Busca canciones, artistas y álbumes mientras escribes (catálogo de Deezer, gratis), explora por géneros,
  o busca vídeos de YouTube / pega un enlace. Suena con el reproductor oficial de YouTube.
- Páginas de artista (populares, álbumes, parecidos, radio) y de álbum; seguir artistas y guardar álbumes.
- Pantalla **Reproduciendo** con colores de la portada, cola, info del artista y **visualizador** animado.
- Menú: Inicio, Buscar, Biblioteca, Tu Onda y Ajustes (barra lateral en PC, barra inferior en el móvil).
- Ajustes: color de la app, colores dinámicos, tipo de visualizador, modo compacto, reproducción automática,
  atajos de teclado, copia de seguridad, vaciar caché, borrar historial…
- Favoritos ♥, listas propias, historial, cola, repetir y aleatorio.
- **Tu Onda**: minutos escuchados, top canciones y artistas, a qué hora escuchas, rachas, tu "perfil" musical
  y una historia a pantalla completa con imagen para compartir. Por año, por mes o desde el principio.
- Teclas multimedia del PC y controles del sistema (Media Session API).
- Aviso de "Hay una versión nueva" con botón **Actualizar** cuando se publica una versión.

> Los datos (favoritos, listas, estadísticas) se guardan **en cada dispositivo**. Para pasarlos a otro:
> Ajustes → Exportar copia / Importar copia.

## Limitaciones (de YouTube, no de la app)

- El vídeo tiene que verse en pantalla mientras suena (condiciones de la API de YouTube), mínimo 200×200 px.
- En el móvil la música se para al bloquear la pantalla o cambiar de app.
- Algunos vídeos oficiales no permiten reproducirse fuera de YouTube: la app los salta sola. La búsqueda ya filtra los que sí se pueden.
- Cupo gratis: 10.000 unidades al día ≈ **100 canciones nuevas al día** (cada canción del catálogo se busca en
  YouTube la primera vez que suena; después queda guardada y no gasta). Buscar y explorar con Deezer no gasta cupo.
- El visualizador es una animación sincronizada con el tempo (BPM) de la canción: el navegador no deja leer el
  sonido real de un reproductor de YouTube incrustado.

## Conseguir la API key de YouTube (gratis)

1. Entra en <https://console.cloud.google.com/> y crea un proyecto (por ejemplo `onda`).
2. **APIs y servicios → Biblioteca** → busca **YouTube Data API v3** → **Habilitar**.
3. **APIs y servicios → Credenciales → Crear credenciales → Clave de API**.
4. Edita la clave y restríngela:
   - *Restricciones de aplicación*: **Sitios web** → `https://TU-PROYECTO.vercel.app/*` y `http://127.0.0.1:5173/*`
   - *Restricciones de API*: solo **YouTube Data API v3**.

## Puesta en marcha (local)

1. Copia `.env.example` a `.env` y pon la clave: `VITE_YOUTUBE_API_KEY=AIza…`
   (si no la pones, la app te la pide en pantalla y la guarda en el navegador).
2. `npm install` y `npm run dev` → <http://127.0.0.1:5173>

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo en 127.0.0.1:5173 |
| `npm run build` | Comprueba tipos y genera `dist/` con el service worker |
| `npm run preview` | Sirve la build en 127.0.0.1:4173 (para probar la PWA) |
| `npm run icons` | Regenera los PNG de los iconos desde `public/icon*.svg` |

## Versión y actualizaciones

La versión que se ve en **Ajustes** sale de `package.json`. Para publicar una nueva:

```
npm version patch
git push --follow-tags
```

El service worker solo guarda en caché los archivos de la app (HTML, CSS, JS, iconos). Las llamadas a
YouTube y Google (`googleapis.com`, `youtube.com`, `ytimg.com`…) van siempre a la red.

## Despliegue en Vercel

El repo está conectado a Vercel: cada `git push` a `main` se publica solo. GitHub Actions ejecuta
`npm run build` en cada push para detectar errores antes. `vercel.json` manda todas las rutas a `index.html`.

Para cambiar la API key en producción: Vercel → proyecto → **Settings → Environment Variables** →
`VITE_YOUTUBE_API_KEY` → guarda y haz **Redeploy**.

Si montas el proyecto desde cero: <https://vercel.com> → *Add New → Project* → importa el repo
(si no aparece, *Adjust GitHub App Permissions*) → añade `VITE_YOUTUBE_API_KEY` → **Deploy**.

## Instalar la app

- **PC (Chrome/Edge) y Android**: botón **Instalar app** (arriba o en Ajustes).
- **iPhone/iPad**: Safari → **Compartir** → **Añadir a pantalla de inicio**.

## Dar acceso a otra persona

1. **Para usar la app**: pásale el enlace de Vercel. No necesita cuenta.
2. **Para ver o modificar el código**: GitHub → el repositorio → **Settings → Collaborators** → *Add people*.
