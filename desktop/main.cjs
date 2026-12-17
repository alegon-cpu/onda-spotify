// Onda para PC: abre la app web en su propia ventana y bloquea los anuncios.
const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, screen, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const discord = require('./discord.cjs');

const APP_URL = process.env.ONDA_URL || 'https://onda-spotify.vercel.app/';
const APP_ORIGIN = new URL(APP_URL).origin;
const LIST_MAX_AGE = 3 * 24 * 60 * 60 * 1000; // listas de bloqueo: se renuevan cada 3 días

app.setAppUserModelId('app.onda.desktop');
app.userAgentFallback = `${app.userAgentFallback} OndaApp/${app.getVersion()}`;
if (!app.requestSingleInstanceLock()) app.quit();

const ytScript =
  fs.readFileSync(path.join(__dirname, 'yt-adblock.js'), 'utf8') +
  '\n;\n' +
  fs.readFileSync(path.join(__dirname, 'yt-spectrum.js'), 'utf8');
ipcMain.on('onda:yt-adblock', (e) => {
  e.returnValue = ytScript;
});
// La ventana de Onda pregunta si es la app (para activar el puente con el escritorio).
ipcMain.on('onda:origin', (e) => {
  e.returnValue = APP_ORIGIN;
});
// Estado del reproductor → Discord Rich Presence.
ipcMain.on('onda:activity', (e, a) => {
  if (new URL(e.senderFrame?.url || 'about:blank').origin === APP_ORIGIN) discord.update(a);
});
ipcMain.on('onda:discord-enabled', (e) => {
  e.returnValue = discord.enabled();
});

// Actualizar la app: baja el instalador nuevo (solo de GitHub, donde se publican las versiones de
// Onda), lo ejecuta en silencio y Onda se vuelve a abrir sola ya actualizada.
const UPDATE_PREFIX = 'https://github.com/alegon-cpu/onda-spotify/';
let updating = false;
ipcMain.handle('onda:install-update', async (e, url) => {
  if (new URL(e.senderFrame?.url || 'about:blank').origin !== APP_ORIGIN) throw new Error('No permitido');
  if (typeof url !== 'string' || !url.startsWith(UPDATE_PREFIX)) throw new Error('Dirección de descarga no válida.');
  if (updating) return;
  updating = true;
  // Primero la actualización pequeña (solo el código de la app, unos MB); si no se puede, la completa
  try {
    if (await lightUpdate(e)) return;
  } catch {
    /* se sigue con el instalador completo */
  }
  try {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const file = path.join(app.getPath('temp'), 'Onda-Setup-update.exe');
    const out = fs.createWriteStream(file);
    let got = 0;
    let last = -1;
    for await (const chunk of res.body) {
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const pct = total ? Math.floor((got * 100) / total) : -1;
      if (pct !== last && !e.sender.isDestroyed()) {
        last = pct;
        e.sender.send('onda:update-progress', pct);
      }
    }
    await new Promise((r, j) => out.end((err) => (err ? j(err) : r())));
    if (total && got !== total) throw new Error('La descarga llegó incompleta.');
    // Primero se cierra Onda del todo y luego se instala: un ayudante oculto espera a que este
    // proceso termine, ejecuta el instalador en silencio (/S) y este vuelve a abrir Onda (--force-run).
    // Así nunca hay que cerrarla a mano.
    runHelper([
      `Start-Process -FilePath ${psq(file)} -ArgumentList '/S','--force-run' -Wait`,
      // por si el instalador no la abriera: se abre aquí (si ya está abierta, no pasa nada)
      `Start-Sleep -Seconds 2`,
      `if (-not (Get-Process -Name 'Onda' -ErrorAction SilentlyContinue)) { Start-Process -FilePath ${psq(process.execPath)} }`,
    ]);
    // cerrar ya y del todo (sin esperas de la página ni de la bandeja)
    quitting = true;
    saveWinState(true);
    discord.stop();
    tray?.destroy();
    setTimeout(() => app.exit(0), 300);
  } catch (err) {
    updating = false;
    throw new Error('No se pudo descargar la app nueva: ' + (err?.message || err));
  }
});

/** Ayudante oculto: espera a que Onda se cierre del todo y hace lo que se le pida (instalar, cambiar archivos…). */
function runHelper(lines) {
  const ps = [
    `try { Wait-Process -Id ${process.pid} -Timeout 15 -ErrorAction Stop } catch {}`,
    `try { Get-Process -Name 'Onda' -ErrorAction Stop | Wait-Process -Timeout 10 -ErrorAction Stop } catch {}`,
    ...lines,
  ].join('; ');
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const cp = require('node:child_process');
  // Lanzado por Windows (WMI) y no como hijo de Onda: así no muere cuando Onda se cierra (antes
  // el ayudante se cerraba con ella y nunca llegaba a instalar: «bucle de actualizar»).
  const cmd = `"${exe}" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand ${Buffer.from(ps, 'utf16le').toString('base64')}`;
  const viaWmi = `$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psq(cmd)}; ProcessStartupInformation = $s }; exit $r.ReturnValue`;
  const r = cp.spawnSync(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', viaWmi], { windowsHide: true, timeout: 20000 });
  if (r.status === 0) return;
  // si WMI no está, como antes
  cp.spawn(exe, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', ps], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
const psq = (x) => `'${String(x).replace(/'/g, "''")}'`;

/**
 * Actualización pequeña: cuando la versión nueva usa el mismo Electron que la instalada, solo cambia
 * el código de Onda para PC (resources/app.asar, unos MB comprimido). Se baja eso, se comprueba que
 * llega entero y sin cambios (huella SHA-256), y con Onda cerrada se pone en su sitio y se abre otra vez.
 * Si algo no cuadra devuelve false y se usa el instalador completo de siempre.
 */
async function lightUpdate(e) {
  if (!app.isPackaged) return false;
  const res = await fetch(`${APP_ORIGIN}/version.json?t=${Date.now()}`, { cache: 'no-store' });
  const a = (await res.json())?.app?.asar;
  if (!a || typeof a.url !== 'string' || !a.url.startsWith(UPDATE_PREFIX) || a.electron !== process.versions.electron || !/^[0-9a-f]{64}$/.test(a.sha256 || '')) return false;
  const target = path.join(process.resourcesPath, 'app.asar');
  // si una vez no se pudo poner esta versión, ya no se intenta: instalador completo (nunca en bucle)
  const failMark = path.join(app.getPath('userData'), `light-update-failed-${String(a.version).replace(/[^\d.]/g, '')}`);
  if (fs.existsSync(failMark)) return false;
  // hay que poder escribir junto al programa (instalación normal, no la portátil de solo lectura)
  try {
    fs.accessSync(process.resourcesPath, fs.constants.W_OK);
  } catch {
    return false;
  }
  const dl = await fetch(a.url, { redirect: 'follow' });
  if (!dl.ok || !dl.body) return false;
  const total = Number(a.size) || Number(dl.headers.get('content-length')) || 0;
  const tmp = path.join(app.getPath('temp'), 'Onda-app-update.bin'); // sin «.asar»: Electron trata esos nombres aparte
  const hash = require('node:crypto').createHash('sha256');
  const gunzip = require('node:zlib').createGunzip();
  const out = fs.createWriteStream(tmp);
  const done = new Promise((r, j) => {
    out.on('finish', r);
    out.on('error', j);
    gunzip.on('error', j);
  });
  gunzip.pipe(out);
  let got = 0;
  let last = -1;
  for await (const chunk of dl.body) {
    got += chunk.length;
    hash.update(chunk);
    if (!gunzip.write(chunk)) await new Promise((r) => gunzip.once('drain', r));
    const pct = total ? Math.min(99, Math.floor((got * 100) / total)) : -1;
    if (pct !== last && !e.sender.isDestroyed()) {
      last = pct;
      e.sender.send('onda:update-progress', pct);
    }
  }
  gunzip.end();
  await done;
  if (hash.digest('hex') !== a.sha256) {
    fs.rm(tmp, { force: true }, () => {});
    return false;
  }
  const ver = String(a.version || '').replace(/[^\d.]/g, '');
  runHelper([
    // cambiar el archivo (con reintentos por si Windows aún lo tiene cogido); si no se puede, Onda se abre como estaba
    `$ok = $false; for ($i = 0; $i -lt 20; $i++) { try { Copy-Item -LiteralPath ${psq(tmp)} -Destination ${psq(target)} -Force -ErrorAction Stop; $ok = $true; break } catch { Start-Sleep -Milliseconds 500 } }`,
    `if (-not $ok) { New-Item -ItemType File -Force -Path ${psq(failMark)} | Out-Null }`,
    `Remove-Item -LiteralPath ${psq(tmp)} -Force -ErrorAction SilentlyContinue`,
    // que «Aplicaciones instaladas» de Windows enseñe la versión nueva
    ...(ver
      ? [
          `Get-ChildItem 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' -ErrorAction SilentlyContinue | ForEach-Object { $k = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue; if ($k.DisplayIcon -like ${psq('*' + process.execPath + '*')}) { Set-ItemProperty $_.PSPath -Name DisplayVersion -Value '${ver}'; Set-ItemProperty $_.PSPath -Name DisplayName -Value 'Onda ${ver}' } }`,
        ]
      : []),
    `Start-Process -FilePath ${psq(process.execPath)}`,
  ]);
  if (!e.sender.isDestroyed()) e.sender.send('onda:update-progress', 100);
  quitting = true;
  saveWinState(true);
  discord.stop();
  tray?.destroy();
  setTimeout(() => app.exit(0), 300);
  return true;
}

async function enableAdblock(ses) {
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'yt-preload.cjs') });

  // (adblock-engine.bin era la caché de las listas completas: se borra)
  fs.rm(path.join(app.getPath('userData'), 'adblock-engine.bin'), { force: true }, () => {});
  const cache = path.join(app.getPath('userData'), 'adblock-ads.bin');
  try {
    if (Date.now() - fs.statSync(cache).mtimeMs > LIST_MAX_AGE) fs.rmSync(cache);
  } catch {}
  try {
    // Solo las listas de anuncios: las "completas" (rastreadores, cookies, molestias…) ocupaban
    // bastante más memoria y Onda solo abre YouTube, Deezer y Firebase.
    const blocker = await ElectronBlocker.fromPrebuiltAdsOnly(fetch, {
      path: cache,
      read: fs.promises.readFile,
      write: fs.promises.writeFile,
    });
    blocker.enableBlockingInSession(ses);
  } catch (err) {
    console.error('No se pudieron cargar las listas de bloqueo:', err);
  }
}

// La ventana se abre exactamente como se dejó: mismo sitio y tamaño, maximizada o a pantalla completa
const STATE_FILE = () => path.join(app.getPath('userData'), 'window.json');
function loadWinState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'));
    const b = s.bounds;
    // solo si sigue cabiendo en alguna pantalla (por si se quitó un monitor)
    const fits = b && screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 20 && b.y < a.y + a.height - 60;
    });
    return { bounds: fits ? b : null, maximized: !!s.maximized, fullscreen: !!s.fullscreen };
  } catch {
    return { bounds: null, maximized: false, fullscreen: false };
  }
}
let saveTimer = 0;
function saveWinState(now) {
  clearTimeout(saveTimer);
  const write = () => {
    if (!win || win.isDestroyed() || mini) return; // el mini reproductor no cuenta como «cómo la dejé»
    const s = {
      // el tamaño «normal» (el de antes de maximizar), para volver a él al desmaximizar
      bounds: win.isMaximized() || win.isFullScreen() || win.isMinimized() ? win.getNormalBounds() : win.getBounds(),
      maximized: win.isMaximized(),
      fullscreen: win.isFullScreen(),
    };
    try {
      fs.writeFileSync(STATE_FILE(), JSON.stringify(s));
    } catch {}
  };
  if (now) write();
  else saveTimer = setTimeout(write, 800);
}

let win;
function createWindow(visible = true) {
  const saved = loadWinState();
  win = new BrowserWindow({
    width: saved.bounds?.width ?? 1280,
    height: saved.bounds?.height ?? 820,
    ...(saved.bounds ? { x: saved.bounds.x, y: saved.bounds.y } : {}),
    minWidth: 380,
    minHeight: 560,
    title: 'Onda',
    backgroundColor: '#0e0d1a',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    // Barra de título propia (la dibuja la app, con "Onda"); los botones de Windows quedan encima.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#d9d3ea', height: 40 },
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegrationInSubFrames: true, // para que el preload llegue al iframe de YouTube
      backgroundThrottling: false, // que la música no se corte al minimizar
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false, // no hay donde escribir textos largos: el corrector solo gastaba memoria
    },
  });
  win.once('ready-to-show', () => {
    if (!visible) return; // recreada en la bandeja para una orden (p. ej. «Reproducir»): se queda escondida
    if (saved.fullscreen) win.setFullScreen(true);
    else if (saved.maximized) win.maximize();
    win.show();
  });
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, () => saveWinState(false));
  win.on('close', (e) => {
    saveWinState(true);
    // «Al cerrar, seguir en la bandeja»: la música sigue y la ventana se esconde
    if (closeToTray && !quitting && tray) {
      e.preventDefault();
      if (mini) setMini(false);
      win.hide();
    }
  });
  // Avisar a Onda cuando la ventana no se ve, para que no gaste dibujando (la música sigue sonando)
  // (con su propia ventana: la global puede haberse liberado ya)
  const w = win;
  const tellHidden = (hidden) => () => {
    if (!w.isDestroyed()) w.webContents.send('onda:hidden', hidden);
  };
  win.on('minimize', tellHidden(true));
  win.on('hide', tellHidden(true));
  win.on('restore', tellHidden(false));
  win.on('show', tellHidden(false));
  win.on('hide', armRelease);
  win.on('show', armRelease);
  // Ventana en segundo plano (p. ej. jugando con Onda detrás): Onda quita los adornos animados
  const tellFocus = (f) => () => {
    if (!w.isDestroyed()) w.webContents.send('onda:focused', f);
  };
  win.on('blur', tellFocus(false));
  win.on('focus', tellFocus(true));

  // Enlaces externos: al navegador del sistema.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== APP_ORIGIN) {
      e.preventDefault();
      void shell.openExternal(url);
    }
  });
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      void win.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            `<body style="background:#0b0915;color:#ddd;font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0">
             <div style="text-align:center"><h2>Sin conexión</h2><p>Onda necesita internet.</p>
             <button onclick="location.href='${APP_URL}'" style="padding:10px 18px;border-radius:20px;border:0;cursor:pointer">Reintentar</button></div></body>`,
          ),
      );
    }
  });

  // creada escondida (desde la bandeja): que Onda sepa que no se ve y no gaste dibujando
  if (!visible) win.webContents.once('did-finish-load', () => win && !win.isDestroyed() && win.webContents.send('onda:hidden', true));
  void win.loadURL(APP_URL);
}

app.on('second-instance', showWin);

// ---------- Bandeja del sistema, atajos y mini reproductor ----------
let tray = null;
let quitting = false;
let closeToTray = false;
let mini = false;
let miniBack = null; // cómo estaba la ventana antes del mini reproductor
let now = null; // { playing, title, artist }

// ---------- Bandeja ligera ----------
// En la bandeja y sin sonar nada durante 10 minutos, la ventana se libera entera (la página de Onda
// es lo que más memoria usa: unos 150-250 MB). Al volver a abrir Onda se crea otra vez y sigue donde
// estabas (tu cola y tu canción se guardan en el aparato). La música nunca se corta: con algo
// sonando no se libera.
const RELEASE_AFTER = 10 * 60 * 1000;
let releaseTimer = null;
let pendingCmd = null;
function armRelease() {
  clearTimeout(releaseTimer);
  releaseTimer = null;
  if (!win || win.isDestroyed() || win.isVisible() || !tray || !closeToTray || quitting || updating || now?.playing) return;
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    if (!win || win.isDestroyed() || win.isVisible() || now?.playing || quitting || updating) return;
    saveWinState(true);
    discord.update(null);
    win.destroy();
    win = null;
    now = null;
    updateTray();
  }, RELEASE_AFTER);
}
/** Si la ventana se liberó, se crea otra (visible o escondida). */
function ensureWin(visible) {
  if (win && !win.isDestroyed()) return false;
  createWindow(visible);
  return true;
}

function showWin() {
  if (ensureWin(true)) return;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}
/** Manda una orden al reproductor de Onda: toggle, next o previous */
function media(cmd) {
  if (ensureWin(false)) {
    // ventana recién creada: la orden se manda cuando Onda haya cargado y recuperado tu cola
    pendingCmd = cmd;
    win.webContents.once('did-finish-load', () =>
      setTimeout(() => {
        if (pendingCmd && win && !win.isDestroyed()) win.webContents.send('onda:media', pendingCmd);
        pendingCmd = null;
      }, 2500),
    );
    return;
  }
  if (win && !win.isDestroyed()) win.webContents.send('onda:media', cmd);
}
function setMini(on) {
  if (!win || win.isDestroyed() || on === mini) return;
  if (on) {
    miniBack = { bounds: win.getBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() };
    if (win.isFullScreen()) win.setFullScreen(false);
    if (win.isMaximized()) win.unmaximize();
    mini = true;
    win.setMinimumSize(300, 96);
    // abajo a la derecha de la pantalla donde está la ventana
    const a = screen.getDisplayMatching(win.getBounds()).workArea;
    win.setBounds({ width: 380, height: 112, x: a.x + a.width - 396, y: a.y + a.height - 128 });
    win.setAlwaysOnTop(true, 'floating');
  } else {
    mini = false;
    win.setAlwaysOnTop(false);
    win.setMinimumSize(380, 560);
    if (miniBack) {
      win.setBounds(miniBack.bounds);
      if (miniBack.fullscreen) win.setFullScreen(true);
      else if (miniBack.maximized) win.maximize();
    }
    miniBack = null;
  }
  win.webContents.send('onda:mini', mini);
  updateTray();
}
function updateTray() {
  if (!tray) return;
  tray.setToolTip(now?.title ? `Onda: ${now.title} · ${now.artist}`.slice(0, 127) : 'Onda');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(now?.title ? [{ label: `${now.title} · ${now.artist}`.slice(0, 60), enabled: false }, { type: 'separator' }] : []),
      { label: now?.playing ? 'Pausar' : 'Reproducir', click: () => media('toggle') },
      { label: 'Siguiente', click: () => media('next') },
      { label: 'Anterior', click: () => media('previous') },
      { type: 'separator' },
      { label: mini ? 'Salir del mini reproductor' : 'Mini reproductor', click: () => (showWin(), setMini(!mini)) },
      { label: 'Abrir Onda', click: showWin },
      { type: 'separator' },
      { label: 'Cerrar Onda', click: () => ((quitting = true), app.quit()) },
    ]),
  );
}
function createTray() {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 32, height: 32 });
    tray = new Tray(img);
    tray.on('click', () => (win?.isVisible() && !win.isMinimized() ? win.focus() : showWin()));
    tray.on('double-click', showWin);
    updateTray();
  } catch {
    tray = null;
  }
}
// Atajos que funcionan aunque Onda esté detrás (jugando, por ejemplo). Las teclas multimedia del
// teclado ya funcionan solas; estos son para teclados sin ellas.
function registerShortcuts() {
  const keys = { 'CommandOrControl+Alt+Space': 'toggle', 'CommandOrControl+Alt+Right': 'next', 'CommandOrControl+Alt+Left': 'previous' };
  for (const [k, cmd] of Object.entries(keys)) {
    try {
      globalShortcut.register(k, () => media(cmd));
    } catch {}
  }
}
const fromOnda = (e) => new URL(e.senderFrame?.url || 'about:blank').origin === APP_ORIGIN;
ipcMain.on('onda:now', (e, a) => {
  if (!fromOnda(e)) return;
  const next = a && a.title ? { playing: !!a.playing, title: String(a.title), artist: String(a.artist || '') } : null;
  if (JSON.stringify(next) === JSON.stringify(now)) return;
  now = next;
  updateTray();
  armRelease();
});
ipcMain.on('onda:mini', (e, on) => fromOnda(e) && setMini(!!on));
ipcMain.on('onda:close-to-tray', (e, on) => {
  if (fromOnda(e)) closeToTray = !!on;
  armRelease();
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await enableAdblock(session.defaultSession);
  createWindow();
  createTray();
  registerShortcuts();
});

// Sin ventanas: se cierra, salvo que se haya liberado para ahorrar memoria (sigue en la bandeja)
app.on('window-all-closed', () => {
  if (tray && closeToTray && !quitting) return;
  app.quit();
});
app.on('before-quit', () => {
  quitting = true;
  discord.stop();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
