# Onda

Reproductor y mando para Spotify Premium. Funciona en el navegador y se instala como app (PWA)
en PC (Chrome/Edge), Android e iPhone/iPad.

- **Este dispositivo**: la música suena dentro de la app (Web Playback SDK).
- **Modo mando**: la app controla la app oficial de Spotify (móvil, PC, altavoces…). Recomendado en iPhone.
- Canción y controles en la pantalla de bloqueo y en las teclas multimedia del PC (Media Session API).
- Aviso de "Hay una versión nueva" con botón **Actualizar** cuando se publica una versión.

## Puesta en marcha (local)

1. Crea una app en <https://developer.spotify.com/dashboard> (marca **Web API** y **Web Playback SDK**).
2. En *Settings → Redirect URIs* añade **las dos**:
   - `http://127.0.0.1:5173/callback` (local)
   - `https://TU-PROYECTO.vercel.app/callback` (producción)
3. Copia `.env.example` a `.env` y pon tu Client ID:
   ```
   VITE_SPOTIFY_CLIENT_ID=tu_client_id
   ```
   (Si no lo pones, la pantalla de login te pedirá el Client ID y lo guarda en el navegador.)
4. `npm install` y `npm run dev` → abre <http://127.0.0.1:5173> (Spotify no acepta `localhost`, usa `127.0.0.1`).

La redirect URI se calcula sola: `window.location.origin + '/callback'`.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo en 127.0.0.1:5173 |
| `npm run build` | Comprueba tipos y genera `dist/` con el service worker |
| `npm run preview` | Sirve la build en 127.0.0.1:4173 (para probar la PWA) |
| `npm run icons` | Regenera los PNG de los iconos desde `public/icon*.svg` |

## Versión y actualizaciones

La versión que se ve en **Ajustes** sale de `package.json`. Para publicar una versión nueva:

```
npm version patch
git push --follow-tags
```

Los usuarios con la app abierta verán el aviso **Hay una versión nueva → Actualizar**.

El service worker solo guarda en caché los archivos de la app (HTML, CSS, JS, iconos).
Las llamadas a `api.spotify.com`, `accounts.spotify.com` y `sdk.scdn.co` van siempre a la red.

## Despliegue en Vercel

Cada `git push` a `main` se publica solo (ver pasos en la sección siguiente). `vercel.json` ya redirige
todas las rutas (incluida `/callback`) a `index.html`. GitHub Actions ejecuta `npm run build` en cada push
para detectar errores antes de publicar.

1. Entra en <https://vercel.com> con tu cuenta de GitHub.
2. **Add New… → Project** → *Import Git Repository*. Si no aparece el repo privado, pulsa
   **Adjust GitHub App Permissions** y dale acceso a ese repositorio.
3. Framework: **Vite** (lo detecta solo). Build: `npm run build`. Output: `dist`.
4. En **Environment Variables** añade `VITE_SPOTIFY_CLIENT_ID` con tu Client ID.
5. **Deploy**. Apunta la URL (`https://TU-PROYECTO.vercel.app`) y añade
   `https://TU-PROYECTO.vercel.app/callback` en las Redirect URIs del dashboard de Spotify.
6. Listo: cada push a `main` despliega a producción; las otras ramas generan una URL de prueba.

## Instalar la app

- **PC (Chrome/Edge) y Android**: botón **Instalar app** en Ajustes (o el icono de instalar de la barra de direcciones).
- **iPhone/iPad**: abre la web en Safari → **Compartir** → **Añadir a pantalla de inicio**.

En iPhone, Safari puede cortar el audio de las webs en segundo plano. Si pasa, la app ofrece cambiar al
**modo mando**.

## Dar acceso a otra persona

1. **GitHub → Settings → Collaborators** (en el repositorio): *Add people* para que pueda **ver o modificar el código**.
2. **Spotify Dashboard → tu app → User Management**: añade su nombre y el email de su cuenta de Spotify
   para que pueda **usar la app**. En modo desarrollo el máximo es **5 usuarios**, y cada uno necesita **Spotify Premium**.
