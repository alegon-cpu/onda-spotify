# Cómo copiar Onda y montar tu propia versión

Onda tiene licencia **MIT** (archivo `LICENSE`): puedes copiarla, cambiarla (a mano o con cualquier IA: Claude,
ChatGPT, Gemini, Cursor…), publicarla con otro nombre y usarla como quieras. Solo hay que dejar el archivo
`LICENSE` dentro de tu copia.

Tu copia es **independiente**: tendrá su propia base de datos, su propia clave de YouTube y su propia web.
No usa nada de la Onda original ni gasta sus cuotas gratuitas. Todo lo que hace falta es gratis.

Tiempo aproximado: 30–45 minutos la primera vez.

Necesitas:

- Una cuenta de **GitHub** (gratis).
- Una cuenta de **Google** (para Firebase y Google Cloud).
- Una cuenta de **Vercel** (gratis, entra con GitHub).
- Para probar en tu ordenador (opcional): **Node.js 20 o superior** y **Git**.

---

## 1. Copiar el repositorio

**Opción fácil (sin instalar nada):** en GitHub abre el repositorio de Onda y pulsa **Fork** (arriba a la derecha) →
**Create fork**. Ya tienes una copia en tu cuenta.

**Opción con tu ordenador:**

```
git clone https://github.com/TU-USUARIO/onda-spotify.git
cd onda-spotify
npm install
```

### Qué decirle a otra IA para que te ayude

Copia esto al empezar la conversación con la IA que uses, y luego pídele lo que quieras cambiar:

> Tengo una copia del proyecto "Onda", con licencia MIT. Es una PWA hecha con React 19, Vite y TypeScript.
> - Busca canciones en el catálogo de Deezer y las reproduce con el reproductor incrustado de YouTube.
> - `api/yt.ts` es una función de Vercel que busca vídeos en YouTube sin gastar cupo.
> - `src/lib/youtube.ts` elige qué vídeo corresponde a cada canción.
> - Las cuentas, listas y amigos van en Firebase (Authentication + Firestore). La configuración está en `src/lib/cloud.ts` y las reglas en `firestore.rules`.
> - `src/lib/sync.ts` sincroniza la biblioteca entre aparatos.
> - `src/lib/remote.ts` es Onda Connect: controlar otro aparato.
> - `desktop/` es la app de Windows (Electron) y `mobile/` la de Android (Capacitor). Las dos cargan la web publicada en Vercel.
> - Las variables están en `.env.example`.
> Quiero [lo que quieras cambiar]. Explícame los pasos y qué archivos tocas.

Ideas para empezar: cambiar el nombre y los colores (`src/styles.css`, `index.html`, `vite.config.ts`), los iconos
(`public/`) o el texto de las pantallas (`src/views/`).

---

## 2. Base de datos: Firebase

Sin Firebase la app funciona, pero sin cuentas, sin amigos y sin sincronizar entre aparatos.

1. Entra en <https://console.firebase.google.com/> → **Crear un proyecto**. Ponle un nombre (por ejemplo `mi-onda`).
   Google Analytics no hace falta.
2. **Authentication** (menú de la izquierda, en *Compilación*) → **Comenzar** → pestaña **Método de acceso** →
   **Correo electrónico/contraseña** → activa solo el primer interruptor → **Guardar**.
3. **Firestore Database** → **Crear base de datos**. Elige **modo de producción** y una ubicación cercana
   (por ejemplo `eur3 (europe-west)`). La ubicación no se puede cambiar después.
4. Dentro de Firestore, pestaña **Reglas**:
   - borra todo lo que haya;
   - abre `firestore.rules` de tu copia, copia **todo** su contenido y pégalo;
   - pulsa **Publicar**.

   Estas reglas hacen que cada persona solo pueda leer y escribir sus propios datos.
   Si alguna vez cambias `firestore.rules`, repite este paso.
5. **Configuración del proyecto** (rueda ⚙ arriba a la izquierda) → **Tus apps** → icono **Web `</>`** →
   ponle un nombre → **Registrar app**. Verás un bloque `firebaseConfig`. Apunta estos cuatro valores:
   `apiKey`, `authDomain`, `projectId` y `appId`.
6. **Authentication → Configuración → Dominios autorizados → Agregar dominio**: añade el dominio que te dará
   Vercel en el paso 4 (por ejemplo `mi-onda.vercel.app`). `localhost` ya viene puesto.
   Si no lo añades, no se podrá entrar en la cuenta desde tu web.

> Los valores de `firebaseConfig` no son secretos: Firebase está hecho para que vayan dentro de la web.
> Lo que protege los datos son las reglas del paso 4.

---

## 3. Clave de YouTube Data API v3

Onda casi siempre busca los vídeos con `api/yt.ts`, que no gasta cupo. La clave oficial solo se usa como plan B
y para importar listas de YouTube. Gratis: 10.000 unidades al día.

1. Entra en <https://console.cloud.google.com/> y arriba elige **Seleccionar proyecto → Proyecto nuevo**
   (o usa el mismo proyecto que creó Firebase; aparece en la lista).
2. **APIs y servicios → Biblioteca** → busca **YouTube Data API v3** → **Habilitar**.
3. **APIs y servicios → Credenciales → Crear credenciales → Clave de API**. Copia la clave (empieza por `AIza`).
4. **Restríngela** (importante). Pulsa la clave para editarla:
   - **Restricciones de aplicación → Sitios web**, y añade:
     - `https://TU-PROYECTO.vercel.app/*`
     - `http://127.0.0.1:5173/*` (para probar en tu ordenador)
   - **Restricciones de API → Restringir clave** → marca solo **YouTube Data API v3**.
   - **Guardar**.

> **Por qué restringirla:** todo lo que empieza por `VITE_` acaba dentro de la web publicada, así que cualquiera
> puede ver la clave. Con la restricción, solo funciona desde tu web, y nadie más puede gastar tu cupo.

---

## 4. Publicar en Vercel

1. Entra en <https://vercel.com> con tu cuenta de GitHub → **Add New… → Project**.
2. Busca tu copia del repositorio y pulsa **Import**. Si no aparece: **Adjust GitHub App Permissions** y dale acceso.
3. Vercel detecta solo que es un proyecto de **Vite**: no cambies *Build Command* ni *Output Directory*.
4. Despliega **Environment Variables** y añade una por una:

   | Nombre | Valor |
   | --- | --- |
   | `VITE_YOUTUBE_API_KEY` | la clave `AIza…` del paso 3 |
   | `VITE_FIREBASE_API_KEY` | `apiKey` del paso 2 |
   | `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` (normalmente `tu-proyecto.firebaseapp.com`) |
   | `VITE_FIREBASE_PROJECT_ID` | `projectId` |
   | `VITE_FIREBASE_APP_ID` | `appId` |

5. **Deploy**. En un minuto tendrás tu web en `https://algo.vercel.app`.
6. Vuelve a Firebase (paso 2.6) y a Google Cloud (paso 3.4) y pon ese dominio si aún no lo habías hecho.

A partir de ahora, cada cambio que subas a la rama `main` de GitHub se publica solo.

Si cambias una variable en Vercel: **Settings → Environment Variables**, guarda, y luego
**Deployments → ⋯ del último → Redeploy**. Las variables `VITE_` se meten en la web al construirla, así que
sin redeploy no se aplican.

### Probarlo en tu ordenador (opcional)

1. Copia `.env.example` a `.env` y rellena los mismos valores.
2. `npm install`
3. `npm run dev`
4. Abre <http://127.0.0.1:5173>.

`.env` nunca se sube a GitHub (está en `.gitignore`).

---

## 5. Tus propias apps de Windows y Android

Las apps cargan la web publicada, así que tienen que apuntar a **tu** Vercel. Cambia
`https://onda-spotify.vercel.app` por tu dirección en estos sitios:

| Archivo | Qué cambiar |
| --- | --- |
| `desktop/main.cjs` | `APP_URL` (dirección que abre la app de Windows) |
| `desktop/discord.cjs` | `ICON` (imagen que sale en Discord) |
| `desktop/selftest.cjs` | la dirección de la prueba de anuncios (opcional) |
| `mobile/capacitor.config.json` | `server.url` (dirección que abre la app de Android) |
| `mobile/android/app/src/main/java/app/onda/mobile/MainActivity.java` | la línea `origins.add("https://…")` |

**Para poder instalar tu app junto a la original** (si no, el móvil o el PC las tratarán como la misma app),
cambia también el identificador:

- **Android:** `appId` en `mobile/capacitor.config.json` y `applicationId` en `mobile/android/app/build.gradle`
  (por ejemplo `com.tunombre.onda`). Deja `namespace` como está.
- **Windows:** `build.appId` y `productName` en `desktop/package.json`.

### Discord Rich Presence (opcional)

La app de Windows enseña en Discord «Escuchando Onda». Para que salga con tu nombre e icono:

1. <https://discord.com/developers/applications> → **New Application** → ponle el nombre que verán tus amigos.
2. Copia el **Application ID** (en *General Information*).
3. En **Rich Presence → Art Assets** puedes subir un icono.
4. Pon tu ID en `CLIENT_ID` de `desktop/discord.cjs` (o en la variable `ONDA_DISCORD_ID` al arrancar).

No hace falta ningún secreto de Discord: solo el ID, que es público.

### Generar el `.exe` (Windows)

```
cd desktop
npm install
npm run dist
```

Sale `desktop/release/Onda-Setup-X.exe` (instalador) y `Onda-portable-X.exe`.

### Generar el `.apk` (Android)

Necesitas **Android Studio**, o al menos el Android SDK y Java (JDK 21 o superior).

```
npm run build
cd mobile
npm install
npx cap sync android
npm run apk
```

Sale `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Pásalo al móvil, ábrelo y permite
*instalar apps de origen desconocido*. Para que una versión nueva se instale encima de la anterior, genérala
siempre desde el mismo ordenador: se firma con su clave de depuración.

---

## Problemas frecuentes

| Qué pasa | Solución |
| --- | --- |
| «No se puede entrar en la cuenta» o error `auth/unauthorized-domain` | Falta tu dominio en Firebase → Authentication → Dominios autorizados |
| Error `permission-denied` al guardar | No publicaste `firestore.rules` (paso 2.4) |
| Las canciones no suenan y la consola dice `API key not valid` o `referer` | Revisa la clave y sus restricciones (paso 3.4) y haz Redeploy |
| Cambié una variable y no se nota | Falta **Redeploy** en Vercel |
| La app de Windows o Android abre la Onda original | Falta cambiar la dirección (paso 5) |

## Ten en cuenta

- Onda usa el reproductor de YouTube y el catálogo público de Deezer. El bloqueo de anuncios de las apps
  (`desktop/yt-adblock.js`) va contra las condiciones de YouTube. Si enseñas o publicas tu copia, puedes quitarlo.
- No pongas nunca claves privadas ni contraseñas dentro del código: van en `.env` (en tu ordenador) o en las
  variables de Vercel.
