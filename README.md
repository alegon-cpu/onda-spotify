# Onda

> **Puedes copiarla.** Onda tiene licencia [MIT](LICENSE). Cualquiera puede copiar este repositorio, hacer un fork,
> modificar el código a mano o con cualquier IA (Claude, ChatGPT, Gemini, Cursor…) y publicar su propia versión.
> Tu copia usa su propia base de datos, su propia clave de YouTube y su propio Vercel, sin gastar los de esta.
> Guía paso a paso: **[COMO_COPIAR_Y_MONTAR.md](COMO_COPIAR_Y_MONTAR.md)**.

Aplicación web (PWA) para escuchar música de YouTube en PC, Android e iPhone. Usa el catálogo de Deezer
para buscar canciones, artistas y álbumes, y el reproductor incrustado de YouTube para reproducirlas.

Funciones:

- Búsqueda de canciones, artistas, álbumes y vídeos de YouTube (también por enlace), y exploración por géneros.
- Páginas de artista y de álbum; seguir artistas y guardar álbumes.
- Favoritos, listas, historial, cola, repetir y aleatorio (repetir y aleatorio se quedan guardados).
- Recomendaciones en Inicio calculadas en el dispositivo a partir del historial y de tus listas
  ("Porque escuchas…", "Basado en tu lista…"), y "Recomendadas" debajo de cada lista para añadir con un toque.
- Pantalla de reproducción con letra sincronizada (LRCLIB), cola, información del artista y un visualizador grande
  cuyos colores fluyen y laten con la música. En el ordenador, el panel derecho puede enseñar la letra o la cola.
- Se ve la portada en lugar del vídeo (se puede activar el vídeo en Ajustes) y todas las canciones tienen portada:
  las que no traen una la buscan en Deezer.
- Las canciones empiezan rápido: `api/yt.ts` busca el vídeo en YouTube sin gastar el cupo de la API oficial, y las
  siguientes de la cola (y la que tienes bajo el ratón) se buscan por adelantado.
- Ahorro de batería: la gráfica se para en pausa o con la app oculta, a 30 fps en el móvil, y en el móvil o con
  poca batería se quitan los efectos de desenfoque.
- Resumen de escuchas ("Tu Onda") por año, mes o total, con imagen para compartir.
- Ajustes de color, visualizador, modo compacto, reproducción automática, atajos de teclado y copia de seguridad.
- Teclas multimedia y controles del sistema (Media Session API).
- Se actualiza sola cuando se publica una versión nueva (si está sonando música, espera a que se pause).
- Cuenta con correo y contraseña, perfil (nombre, @usuario, foto) y amigos: los añades por su @usuario y ves qué están escuchando.
- Importar listas de Spotify, YouTube Music, YouTube o Deezer pegando su enlace, o una lista de canciones en texto.

> Con cuenta, favoritos, listas, historial, artistas y álbumes guardados y ajustes se guardan **en tu cuenta**
> y son iguales en todos tus aparatos (`src/lib/sync.ts`). Sin cuenta se quedan en el dispositivo; para pasarlos
> a otro: Ajustes → Exportar copia / Importar copia.
>
> **Onda Connect** (1.7.0): con la misma cuenta, el botón de aparatos de la barra elige dónde suena la música.
> Desde el móvil puedes controlar lo que suena en el ordenador (y al revés) o traerte la música con «Escuchar aquí»
> (`src/lib/remote.ts`, `src/hooks/useConnected.ts`). Las listas y favoritos se pueden ordenar por fecha en que se
> añadieron, título, artista, álbum o duración.
>
> **Listas enlazadas** (1.8.0): al importar una lista de Spotify, Deezer o YouTube con «Mantenerla al día», Onda
> mira la original cada 30 min (YouTube, cada 6 h) y al abrirla, y añade o quita las mismas canciones (`src/lib/linked.ts`).
> Lo que quitas aquí no vuelve; lo que añades tú se queda al final. Una lista que ya tenías se enlaza con su botón
> «Enlazar» (1.8.1): se quedan sus canciones y entran las que falten de la original.

## Limitaciones (de YouTube, no de la app)

- El vídeo tiene que verse en pantalla mientras suena (condiciones de la API de YouTube), mínimo 200×200 px.
- En la app de Android (1.6.0 o posterior) la música sigue con la app cerrada o la pantalla bloqueada, con controles en la barra de notificaciones y en la pantalla de bloqueo. En el navegador del móvil se para al cambiar de app.
- Algunos vídeos oficiales no permiten reproducirse fuera de YouTube: la app los salta sola. La búsqueda ya filtra los que sí se pueden.
- Cupo gratuito: 10.000 unidades al día, unas 100 canciones nuevas al día (cada canción del catálogo se busca en
  YouTube la primera vez que suena; después queda guardada y no gasta). Buscar y explorar con Deezer no gasta cupo.
- El visualizador es una animación sincronizada con el tempo (BPM) de la canción: el navegador no deja leer el
  sonido real de un reproductor de YouTube incrustado.

## Conseguir la API key de YouTube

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

## Cuentas, perfil y amigos (Firebase)

Sin configurar, la app funciona igual pero sin cuentas. Para activarlas (gratis):

1. Entra en <https://console.firebase.google.com/> → **Crear un proyecto** (Analytics no hace falta).
2. **Authentication → Comenzar → Correo electrónico/contraseña → Habilitar** (solo la primera opción).
3. **Firestore Database → Crear base de datos** → modo producción → ubicación en Europa.
   En la pestaña **Reglas**, pega el contenido de `firestore.rules` y pulsa **Publicar**.
4. **Configuración del proyecto (⚙) → Tus apps → Web (`</>`)** → registra "Onda" y copia
   `apiKey`, `authDomain`, `projectId` y `appId`.
5. Ponlos en Vercel (**Settings → Environment Variables**) como `VITE_FIREBASE_API_KEY`,
   `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` y `VITE_FIREBASE_APP_ID`, y haz **Redeploy**.
   Para probar en local, en `.env`.
6. **Authentication → Configuración → Dominios autorizados**: añade `onda-spotify.vercel.app`.

Qué se guarda en Firebase: tu perfil público (nombre, @usuario, foto pequeña, bio), a quién sigues y la canción
que suena si tienes activado *Compartir lo que escucho*, y tu biblioteca y ajustes en `users/{uid}/library`
(privado: solo lo lees tú). Si ya tenías publicadas las reglas, vuelve a pegar `firestore.rules` y pulsa **Publicar**.

Para probar sin proyecto real: `npx firebase-tools emulators:start --project demo-onda` y, en otra terminal,
`npm run dev -- --mode emulator --port 5174` (usa `.env.emulator`).

## Instalar la app

- PC (Chrome/Edge) y Android: botón **Instalar app** (arriba o en Ajustes).
- iPhone/iPad: Safari → **Compartir** → **Añadir a pantalla de inicio**.

## App descargable sin anuncios (PC y Android)

Además de la versión web hay dos apps que abren `https://onda-spotify.vercel.app` en su propia ventana y
bloquean los anuncios del reproductor de YouTube. Como cargan la web, cada `git push` también les llega a ellas;
solo hay que volver a generarlas si se cambia el código de `desktop/` o `mobile/`.

La web se actualiza sola en las dos (y en la versión de navegador): al publicar una versión nueva se recarga
en cuanto no está sonando música. Solo hay que reinstalar el .exe o el .apk si cambia el código de `desktop/` o `mobile/`.

Las dos usan `desktop/yt-adblock.js`, un script que se mete en el reproductor de YouTube, borra los datos de
anuncios y, si aun así empieza uno, lo silencia y lo salta. La de PC además usa las listas de uBlock/EasyList
(librería de Ghostery). Va contra las condiciones de YouTube y puede dejar de funcionar si YouTube cambia algo.

Solo en la de PC:

- **Gráfica de sonido real**: `desktop/yt-spectrum.js` mide las frecuencias del vídeo que suena y se las pasa a la
  ventana. En la web y en Android la gráfica sigue el ritmo de la canción (el navegador no deja leer el sonido de YouTube).
- **Volumen hasta el 200 %** (también en Android desde la 1.8.0), con un limitador para que no se rompa el sonido.
- Al minimizar la ventana deja de dibujar animaciones (la música sigue).
- **Discord Rich Presence**: tu perfil de Discord enseña "Escuchando Onda" con la canción, el artista, la portada y el
  tiempo (se puede quitar en Ajustes). Usa la aplicación "Onda" de Discord, cuyo ID está en `desktop/discord.cjs`.

### PC (Windows) — `desktop/`

```
cd desktop
npm install
npm start          # probarla
npm run dist       # genera release/Onda-Setup-X.exe (instalador) y release/Onda-portable-X.exe
```

`npx electron selftest.cjs on|off` reproduce varios vídeos ocultos y dice si apareció algún anuncio.

### Android — `mobile/`

Necesita Java (JDK 21 o superior) y el Android SDK (`mobile/android/local.properties` dice dónde está;
Android Studio lo crea solo).

```
cd mobile
npm install
npm run apk        # genera android/app/build/outputs/apk/debug/app-debug.apk
```

Para instalarla: pasa el `.apk` al móvil, ábrelo y permite *instalar apps de origen desconocido*.
Para que una versión nueva se instale encima de la anterior, hay que generarla desde este mismo PC
(se firma con la clave de depuración de `~/.android/debug.keystore`).

En iPhone no se puede: Apple no deja instalar apps fuera de la App Store.

## Dar acceso a otra persona

1. **Para usar la app**: pásale el enlace de Vercel. No necesita cuenta.
2. **Para ver o modificar el código**: GitHub → el repositorio → **Settings → Collaborators** → *Add people*.

## Licencia

[MIT](LICENSE): úsala, cópiala y cámbiala como quieras. Para montar tu propia copia desde cero, sigue
[COMO_COPIAR_Y_MONTAR.md](COMO_COPIAR_Y_MONTAR.md).
