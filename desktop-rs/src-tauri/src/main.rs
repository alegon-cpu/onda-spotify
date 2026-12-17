// Onda para PC (Rust + Tauri): abre la app web en su propia ventana y bloquea los anuncios.
// Hace lo mismo que la versión de Electron, pero usa el navegador que ya trae Windows (WebView2)
// en vez de llevar uno dentro: el programa pesa unos pocos MB y gasta menos memoria.
#![windows_subsystem = "windows"]

mod blocker;
mod discord;
mod update;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const DEFAULT_URL: &str = "https://onda-spotify.vercel.app/";
// En la bandeja y sin sonar nada durante 10 minutos, la ventana se libera entera (la página de Onda
// es lo que más memoria usa). Al volver a abrir Onda se crea otra vez y sigue donde estabas.
const RELEASE_AFTER: Duration = Duration::from_secs(10 * 60);

fn app_url() -> String {
    std::env::var("ONDA_URL").unwrap_or_else(|_| DEFAULT_URL.to_string())
}
fn app_origin() -> String {
    let u = tauri::Url::parse(&app_url()).expect("ONDA_URL");
    u.origin().ascii_serialization()
}
/// Modo prueba: ventana escondida, sin sonido y con las herramientas de depuración en un puerto.
fn test_mode() -> Option<String> {
    std::env::var("ONDA_TEST_PORT").ok()
}

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
struct Now {
    playing: bool,
    title: String,
    artist: String,
}

#[derive(Clone, Copy, Serialize, Deserialize, Debug)]
struct Bounds {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Serialize, Deserialize, Default)]
struct WinState {
    bounds: Option<Bounds>,
    #[serde(default)]
    maximized: bool,
    #[serde(default)]
    fullscreen: bool,
}

#[derive(Default)]
struct St {
    quitting: bool,
    updating: bool,
    close_to_tray: bool,
    mini: bool,
    /// cómo estaba la ventana antes del mini reproductor
    mini_back: Option<(Bounds, bool, bool)>,
    now: Option<Now>,
    /// el último tamaño «normal» (sin maximizar ni pantalla completa), para guardarlo
    normal: Option<Bounds>,
    /// orden para la ventana que se está creando (p. ej. «Reproducir» desde la bandeja)
    pending_cmd: Option<String>,
    /// se creó escondida (desde la bandeja)
    created_hidden: bool,
    minimized: bool,
    has_tray: bool,
}

static ST: LazyLock<Mutex<St>> = LazyLock::new(|| Mutex::new(St::default()));
static RELEASE_GEN: AtomicU64 = AtomicU64::new(0);
static SAVE_GEN: AtomicU64 = AtomicU64::new(0);

fn st() -> std::sync::MutexGuard<'static, St> {
    ST.lock().unwrap_or_else(|e| e.into_inner())
}

fn main_win(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

// ---------- La ventana se abre exactamente como se dejó ----------

fn state_file(app: &AppHandle) -> PathBuf {
    if let Ok(d) = std::env::var("ONDA_TEST_DATA") {
        return PathBuf::from(d).join("window.json");
    }
    app.path().app_config_dir().unwrap_or_else(|_| std::env::temp_dir()).join("window.json")
}

fn load_win_state(app: &AppHandle) -> WinState {
    let Ok(s) = std::fs::read_to_string(state_file(app)) else { return WinState::default() };
    let Ok(mut w) = serde_json::from_str::<WinState>(&s) else { return WinState::default() };
    // solo si sigue cabiendo en alguna pantalla (por si se quitó un monitor)
    if let Some(b) = w.bounds {
        let fits = app.available_monitors().unwrap_or_default().iter().any(|m| {
            let a = m.work_area();
            let (ax, ay, aw, ah) = (a.position.x, a.position.y, a.size.width as i32, a.size.height as i32);
            b.x < ax + aw - 80 && b.x + b.width as i32 > ax + 80 && b.y >= ay - 20 && b.y < ay + ah - 60
        });
        if !fits {
            w.bounds = None;
        }
    }
    w
}

fn bounds_of(w: &WebviewWindow) -> Option<Bounds> {
    let p = w.outer_position().ok()?;
    let s = w.inner_size().ok()?;
    Some(Bounds { x: p.x, y: p.y, width: s.width, height: s.height })
}

fn save_win_state(app: &AppHandle, now: bool) {
    let gen = SAVE_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    let write = move || {
        if SAVE_GEN.load(Ordering::SeqCst) != gen {
            return;
        }
        let Some(w) = main_win(&app) else { return };
        let (mini, normal) = {
            let s = st();
            (s.mini, s.normal)
        };
        if mini {
            return; // el mini reproductor no cuenta como «cómo la dejé»
        }
        let state = WinState {
            bounds: normal.or_else(|| bounds_of(&w)),
            maximized: w.is_maximized().unwrap_or(false),
            fullscreen: w.is_fullscreen().unwrap_or(false),
        };
        let f = state_file(&app);
        if let Some(d) = f.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        let _ = std::fs::write(f, serde_json::to_string(&state).unwrap_or_default());
    };
    if now {
        write();
    } else {
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(800));
            write();
        });
    }
}

/// Recuerda el tamaño normal mientras la ventana no está maximizada, minimizada ni en mini.
fn track_normal(w: &WebviewWindow) {
    if st().mini {
        return;
    }
    if w.is_maximized().unwrap_or(false) || w.is_fullscreen().unwrap_or(false) || w.is_minimized().unwrap_or(false) {
        return;
    }
    if let Some(b) = bounds_of(w) {
        st().normal = Some(b);
    }
}

// ---------- Datos de la app anterior (Electron) ----------

/// La primera vez, se copian tus datos guardados de la versión anterior (biblioteca, cola, ajustes,
/// sesión iniciada…) para que todo siga igual. Si ya hay datos nuevos, no se toca nada.
/// Carpeta de datos del navegador de Onda (en pruebas, una aparte para no tocar los de verdad).
fn data_dir(app: &AppHandle) -> Option<PathBuf> {
    if let Ok(d) = std::env::var("ONDA_TEST_DATA") {
        return Some(PathBuf::from(d));
    }
    app.path().app_local_data_dir().ok()
}

fn migrate_from_electron(app: &AppHandle) {
    let Some(base) = data_dir(app) else { return };
    let new_default = base.join("EBWebView").join("Default");
    if new_default.exists() {
        return;
    }
    let old = match std::env::var_os("ONDA_TEST_OLD") {
        Some(o) => PathBuf::from(o),
        None if test_mode().is_some() => return,
        None => {
            let Some(roaming) = std::env::var_os("APPDATA") else { return };
            PathBuf::from(roaming).join("Onda")
        }
    };
    if !old.join("Local Storage").exists() && !old.join("IndexedDB").exists() {
        return;
    }
    let _ = std::fs::create_dir_all(&new_default);
    for d in ["Local Storage", "IndexedDB"] {
        let from = old.join(d);
        if from.exists() {
            let _ = copy_dir(&from, &new_default.join(d));
        }
    }
}

fn copy_dir(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let p = e.path();
        let name = e.file_name();
        // el candado de LevelDB es de la app vieja: no se copia
        if name == "LOCK" {
            continue;
        }
        if e.file_type()?.is_dir() {
            copy_dir(&p, &to.join(&name))?;
        } else {
            std::fs::copy(&p, to.join(&name))?;
        }
    }
    Ok(())
}

// ---------- Ventana ----------

fn user_agent() -> String {
    let edge = tauri::webview_version().unwrap_or_else(|_| "131.0.0.0".into());
    let major = edge.split('.').next().unwrap_or("131").to_string();
    format!(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36 Edg/{edge} OndaApp/{VERSION} OndaRust/{VERSION}"
    )
}

fn browser_args() -> String {
    // los de Tauri, más: que la música empiece sola, y que nada se frene con la ventana escondida
    // (lo que en Electron era backgroundThrottling: false)
    let mut a = String::from(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion \
         --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling \
         --disable-renderer-backgrounding --disable-backgrounding-occluded-windows",
    );
    if let Some(port) = test_mode() {
        a.push_str(&format!(" --mute-audio --remote-debugging-port={port}"));
    }
    a
}

fn yt_script() -> String {
    format!(
        "{}\n;\n{}",
        include_str!("../../../desktop/yt-adblock.js"),
        include_str!("../../../desktop/yt-spectrum.js")
    )
}

/// Registro de la prueba (solo en modo prueba)
fn test_log(line: &str) {
    if let Ok(d) = std::env::var("ONDA_TEST_DATA") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(PathBuf::from(d).with_extension("log")) {
            let _ = writeln!(f, "{line}");
        }
    }
}

fn open_external(url: &str) {
    if !(url.starts_with("http://") || url.starts_with("https://") || url.starts_with("mailto:")) {
        return;
    }
    use windows::core::{w, HSTRING};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    unsafe {
        ShellExecuteW(None, w!("open"), &HSTRING::from(url), None, None, SW_SHOWNORMAL);
    }
}

const OFFLINE_HTML: &str = r#"<!doctype html><meta charset="utf-8"><body style="background:#0b0915;color:#ddd;font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0;-webkit-app-region:drag">
<div style="text-align:center"><h2>Sin conexión</h2><p>Onda necesita internet.</p>
<button onclick="location.href='__URL__'" style="-webkit-app-region:no-drag;padding:10px 18px;border-radius:20px;border:0;cursor:pointer">Reintentar</button>
<button onclick="location.href='https://cerrar.onda.invalid/'" style="-webkit-app-region:no-drag;padding:10px 18px;border-radius:20px;border:1px solid #555;background:none;color:#ddd;cursor:pointer;margin-left:6px">Cerrar</button></div></body>"#;

fn create_window(app: &AppHandle, visible: bool) -> Option<WebviewWindow> {
    let saved = load_win_state(app);
    let origin = app_origin();
    let bridge = include_str!("bridge.js").replace("__ORIGIN__", &origin);
    let nav_origin = origin.clone();
    let app_for_load = app.clone();
    let app_for_nav = app.clone();
    let hidden = visible == false || test_mode().is_some();
    {
        let mut s = st();
        s.created_hidden = hidden;
        s.normal = saved.bounds;
        s.minimized = false;
    }
    let mut b = WebviewWindowBuilder::new(app, "main", WebviewUrl::External("about:blank".parse().unwrap()));
    if let Some(d) = data_dir(app) {
        b = b.data_directory(d);
    }
    let w = b
        .title("Onda")
        .inner_size(1280.0, 820.0)
        .min_inner_size(380.0, 560.0)
        // barra de título propia (la dibuja Onda, con sus botones)
        .decorations(false)
        .shadow(true)
        .visible(false)
        .background_color(tauri::window::Color(14, 13, 26, 255))
        .user_agent(&user_agent())
        .additional_browser_args(&browser_args())
        .devtools(test_mode().is_some())
        .initialization_script(bridge)
        // en el reproductor de YouTube: el bloqueador, la gráfica de sonido y el volumen
        .initialization_script_for_all_frames(yt_script())
        .on_navigation(move |url| {
            // botón «Cerrar» de la página sin conexión (no hay barra de título ahí)
            if url.host_str() == Some("cerrar.onda.invalid") {
                if let Some(w) = main_win(&app_for_nav) {
                    let _ = w.close();
                }
                return false;
            }
            let s = url.scheme();
            if s == "about" || s == "data" || url.origin().ascii_serialization() == nav_origin {
                return true;
            }
            // enlaces de fuera: al navegador del sistema
            open_external(url.as_str());
            false
        })
        .on_new_window(|url, _| {
            open_external(url.as_str());
            NewWindowResponse::Deny
        })
        .on_page_load(move |w, p| {
            if p.event() != PageLoadEvent::Finished || p.url().origin().ascii_serialization() != app_origin() {
                return;
            }
            let (hidden, cmd) = {
                let mut s = st();
                (s.created_hidden, s.pending_cmd.take())
            };
            if hidden {
                let _ = w.emit("onda:hidden", true);
            }
            if let Some(cmd) = cmd {
                // la orden se manda cuando Onda haya cargado y recuperado tu cola
                let app = app_for_load.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(2500));
                    if let Some(w) = main_win(&app) {
                        let _ = w.emit("onda:media", cmd);
                    }
                });
            }
        })
        .build()
        .ok()?;

    if let Some(b) = saved.bounds {
        let _ = w.set_position(PhysicalPosition::new(b.x, b.y));
        let _ = w.set_size(PhysicalSize::new(b.width, b.height));
    }
    setup_webview(&w);
    let app2 = app.clone();
    let w2 = w.clone();
    w.on_window_event(move |ev| on_window_event(&app2, &w2, ev));
    if !hidden {
        if saved.fullscreen {
            let _ = w.set_fullscreen(true);
        } else if saved.maximized {
            let _ = w.maximize();
        }
        let _ = w.show();
        let _ = w.set_focus();
    }
    Some(w)
}

/// Ajustes de WebView2 que Tauri no trae: arrastrar la ventana desde la barra de Onda, el bloqueo
/// de anuncios en la red y la página de «Sin conexión». Después se abre Onda.
fn setup_webview(w: &WebviewWindow) {
    let url = app_url();
    let _ = w.with_webview(move |pw| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use webview2_com::{take_pwstr, NavigationCompletedEventHandler, WebResourceRequestedEventHandler};
        use windows::core::{w, Interface, BOOL, HSTRING, PWSTR};
        let Ok(core) = pw.controller().CoreWebView2() else {
            test_log("sin CoreWebView2");
            return;
        };
        test_log("webview listo");
        let env = pw.environment();
        if let Ok(s) = core.Settings() {
            // la barra de título de Onda (app-region: drag) mueve la ventana, con doble clic para maximizar
            if let Ok(s9) = s.cast::<ICoreWebView2Settings9>() {
                let _ = s9.SetIsNonClientRegionSupportEnabled(true);
            }
            let _ = s.SetIsStatusBarEnabled(false);
            let _ = s.SetIsZoomControlEnabled(false);
            if let Ok(s3) = s.cast::<ICoreWebView2Settings3>() {
                let _ = s3.SetAreBrowserAcceleratorKeysEnabled(test_mode().is_some());
            }
        }
        // Bloqueo de anuncios en todas las peticiones (también las del reproductor de YouTube)
        if let Ok(c22) = core.cast::<ICoreWebView2_22>() {
            let _ = c22.AddWebResourceRequestedFilterWithRequestSourceKinds(
                w!("*"),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            );
        } else {
            let _ = core.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
        }
        let origin = app_origin();
        let mut tok = 0i64;
        let _ = core.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let req = args.Request()?;
                let mut p = PWSTR::null();
                req.Uri(&mut p)?;
                let uri = take_pwstr(p);
                if uri.starts_with(&origin) {
                    return Ok(());
                }
                let mut ctx = COREWEBVIEW2_WEB_RESOURCE_CONTEXT::default();
                args.ResourceContext(&mut ctx)?;
                let kind = match ctx {
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT => "sub_frame",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_STYLESHEET => "stylesheet",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE => "image",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA => "media",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FONT => "font",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT => "script",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST => "xhr",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH => "xhr",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_WEBSOCKET => "websocket",
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_PING => "ping",
                    _ => "other",
                };
                let mut source = String::new();
                if let Ok(h) = req.Headers() {
                    let mut r = PWSTR::null();
                    if h.GetHeader(w!("Referer"), &mut r).is_ok() && !r.is_null() {
                        source = take_pwstr(r);
                    }
                }
                if source.is_empty() {
                    source = origin.clone();
                }
                let block = blocker::should_block(&uri, &source, kind);
                if test_mode().is_some() {
                    test_log(&format!("{kind} block={block} {}", &uri[..uri.len().min(120)]));
                }
                if block {
                    if let Ok(resp) = env.CreateWebResourceResponse(None, 403, w!("Blocked"), w!("")) {
                        let _ = args.SetResponse(&resp);
                    }
                }
                Ok(())
            })),
            &mut tok,
        );
        // Sin internet: una página propia con «Reintentar»
        let url2 = url.clone();
        let _ = core.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
                let (Some(sender), Some(args)) = (sender, args) else { return Ok(()) };
                let mut ok = BOOL::default();
                args.IsSuccess(&mut ok)?;
                if ok.as_bool() {
                    return Ok(());
                }
                let mut status = COREWEBVIEW2_WEB_ERROR_STATUS::default();
                args.WebErrorStatus(&mut status)?;
                let offline = [
                    COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_ABORTED,
                    COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_RESET,
                    COREWEBVIEW2_WEB_ERROR_STATUS_DISCONNECTED,
                    COREWEBVIEW2_WEB_ERROR_STATUS_CANNOT_CONNECT,
                    COREWEBVIEW2_WEB_ERROR_STATUS_HOST_NAME_NOT_RESOLVED,
                    COREWEBVIEW2_WEB_ERROR_STATUS_TIMEOUT,
                    COREWEBVIEW2_WEB_ERROR_STATUS_SERVER_UNREACHABLE,
                ];
                if offline.contains(&status) {
                    let html = OFFLINE_HTML.replace("__URL__", &url2);
                    let _ = sender.NavigateToString(&HSTRING::from(html));
                }
                Ok(())
            })),
            &mut tok,
        );
        let _ = core.Navigate(&HSTRING::from(url));
    });
}

fn on_window_event(app: &AppHandle, w: &WebviewWindow, ev: &WindowEvent) {
    match ev {
        WindowEvent::CloseRequested { api, .. } => {
            save_win_state(app, true);
            let (to_tray, quitting, mini) = {
                let s = st();
                (s.close_to_tray && s.has_tray, s.quitting, s.mini)
            };
            // «Al cerrar, seguir en la bandeja»: la música sigue y la ventana se esconde
            if to_tray && !quitting {
                api.prevent_close();
                if mini {
                    set_mini(app, false);
                }
                let _ = w.hide();
                let _ = w.emit("onda:hidden", true);
                arm_release(app);
            }
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            // minimizar y restaurar llegan como cambios de tamaño
            let min = w.is_minimized().unwrap_or(false);
            let changed = {
                let mut s = st();
                let c = s.minimized != min;
                s.minimized = min;
                c
            };
            if changed {
                let _ = w.emit("onda:hidden", min);
            }
            let _ = w.emit("onda:maximized", w.is_maximized().unwrap_or(false));
            track_normal(w);
            save_win_state(app, false);
        }
        // Ventana en segundo plano (p. ej. jugando con Onda detrás): Onda quita los adornos animados
        WindowEvent::Focused(f) => {
            let _ = w.emit("onda:focused", *f);
        }
        _ => {}
    }
}

fn arm_release(app: &AppHandle) {
    let gen = RELEASE_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let can = |app: &AppHandle| {
        let Some(w) = main_win(app) else { return false };
        let s = st();
        !w.is_visible().unwrap_or(true) && s.has_tray && s.close_to_tray && !s.quitting && !s.updating && !s.now.as_ref().is_some_and(|n| n.playing)
    };
    if !can(app) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let after = std::env::var("ONDA_TEST_RELEASE_S").ok().and_then(|v| v.parse().ok()).map(Duration::from_secs).unwrap_or(RELEASE_AFTER);
        std::thread::sleep(after);
        if RELEASE_GEN.load(Ordering::SeqCst) != gen || !can(&app) {
            return;
        }
        let a2 = app.clone();
        let _ = app.run_on_main_thread(move || {
            save_win_state(&a2, true);
            discord::update(None);
            if let Some(w) = main_win(&a2) {
                let _ = w.destroy();
            }
            st().now = None;
            update_tray(&a2);
        });
    });
}

/// Si la ventana se liberó, se crea otra (visible o escondida). Devuelve true si la creó.
fn ensure_win(app: &AppHandle, visible: bool) -> bool {
    if main_win(app).is_some() {
        return false;
    }
    create_window(app, visible);
    true
}

fn show_win(app: &AppHandle) {
    if ensure_win(app, true) {
        return;
    }
    let Some(w) = main_win(app) else { return };
    if w.is_minimized().unwrap_or(false) {
        let _ = w.unminimize();
    }
    if !w.is_visible().unwrap_or(true) {
        let _ = w.show();
        let _ = w.emit("onda:hidden", false);
        st().created_hidden = false;
        RELEASE_GEN.fetch_add(1, Ordering::SeqCst);
    }
    let _ = w.set_focus();
}

/// Manda una orden al reproductor de Onda: toggle, next o previous
fn media(app: &AppHandle, cmd: &str) {
    if main_win(app).is_none() {
        // ventana recién creada: la orden se manda cuando Onda haya cargado
        st().pending_cmd = Some(cmd.to_string());
        ensure_win(app, false);
        return;
    }
    if let Some(w) = main_win(app) {
        let _ = w.emit("onda:media", cmd);
    }
}

fn set_mini(app: &AppHandle, on: bool) {
    let Some(w) = main_win(app) else { return };
    if st().mini == on {
        return;
    }
    let scale = w.scale_factor().unwrap_or(1.0);
    if on {
        let back = (st().normal.or_else(|| bounds_of(&w)), w.is_maximized().unwrap_or(false), w.is_fullscreen().unwrap_or(false));
        if back.2 {
            let _ = w.set_fullscreen(false);
        }
        if back.1 {
            let _ = w.unmaximize();
        }
        {
            let mut s = st();
            s.mini = true;
            s.mini_back = back.0.map(|b| (b, back.1, back.2));
        }
        let _ = w.set_min_size(Some(LogicalSize::new(300.0, 96.0)));
        // abajo a la derecha de la pantalla donde está la ventana
        let (mw, mh) = ((380.0 * scale) as i32, (112.0 * scale) as i32);
        let _ = w.set_size(PhysicalSize::new(mw as u32, mh as u32));
        if let Ok(Some(m)) = w.current_monitor() {
            let a = m.work_area();
            let x = a.position.x + a.size.width as i32 - (396.0 * scale) as i32;
            let y = a.position.y + a.size.height as i32 - (128.0 * scale) as i32;
            let _ = w.set_position(PhysicalPosition::new(x, y));
        }
        let _ = w.set_always_on_top(true);
    } else {
        let back = {
            let mut s = st();
            s.mini = false;
            s.mini_back.take()
        };
        let _ = w.set_always_on_top(false);
        let _ = w.set_min_size(Some(LogicalSize::new(380.0, 560.0)));
        if let Some((b, max, full)) = back {
            let _ = w.set_size(PhysicalSize::new(b.width, b.height));
            let _ = w.set_position(PhysicalPosition::new(b.x, b.y));
            if full {
                let _ = w.set_fullscreen(true);
            } else if max {
                let _ = w.maximize();
            }
        }
    }
    let _ = w.emit("onda:mini", on);
    update_tray(app);
}

// ---------- Bandeja del sistema y atajos ----------

fn update_tray(app: &AppHandle) {
    let Some(tray) = app.tray_by_id("onda") else { return };
    let (now, mini) = {
        let s = st();
        (s.now.clone(), s.mini)
    };
    let tip = match &now {
        Some(n) if !n.title.is_empty() => format!("Onda: {} · {}", n.title, n.artist).chars().take(127).collect(),
        _ => "Onda".to_string(),
    };
    let _ = tray.set_tooltip(Some(tip));
    let build = || -> tauri::Result<Menu<tauri::Wry>> {
        let m = Menu::new(app)?;
        if let Some(n) = now.as_ref().filter(|n| !n.title.is_empty()) {
            let label: String = format!("{} · {}", n.title, n.artist).chars().take(60).collect();
            m.append(&MenuItem::with_id(app, "info", label, false, None::<&str>)?)?;
            m.append(&PredefinedMenuItem::separator(app)?)?;
        }
        let playing = now.as_ref().is_some_and(|n| n.playing);
        m.append(&MenuItem::with_id(app, "toggle", if playing { "Pausar" } else { "Reproducir" }, true, None::<&str>)?)?;
        m.append(&MenuItem::with_id(app, "next", "Siguiente", true, None::<&str>)?)?;
        m.append(&MenuItem::with_id(app, "previous", "Anterior", true, None::<&str>)?)?;
        m.append(&PredefinedMenuItem::separator(app)?)?;
        m.append(&MenuItem::with_id(app, "mini", if mini { "Salir del mini reproductor" } else { "Mini reproductor" }, true, None::<&str>)?)?;
        m.append(&MenuItem::with_id(app, "open", "Abrir Onda", true, None::<&str>)?)?;
        m.append(&PredefinedMenuItem::separator(app)?)?;
        m.append(&MenuItem::with_id(app, "quit", "Cerrar Onda", true, None::<&str>)?)?;
        Ok(m)
    };
    if let Ok(m) = build() {
        let _ = tray.set_menu(Some(m));
    }
}

fn create_tray(app: &AppHandle) {
    let Some(icon) = app.default_window_icon().cloned() else { return };
    let tray = TrayIconBuilder::with_id("onda")
        .icon(icon)
        .tooltip("Onda")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "toggle" => media(app, "toggle"),
            "next" => media(app, "next"),
            "previous" => media(app, "previous"),
            "mini" => {
                show_win(app);
                let on = !st().mini;
                set_mini(app, on);
            }
            "open" => show_win(app),
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                let app = t.app_handle();
                match main_win(app) {
                    Some(w) if w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false) => {
                        let _ = w.set_focus();
                    }
                    _ => show_win(app),
                }
            }
        })
        .build(app);
    if tray.is_ok() {
        st().has_tray = true;
        update_tray(app);
    }
}

fn quit(app: &AppHandle) {
    st().quitting = true;
    save_win_state(app, true);
    discord::stop();
    // un momento para que Discord se entere de que ya no suena nada
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(250));
        app.exit(0);
    });
}

// ---------- Órdenes que manda la web ----------

fn from_onda(w: &WebviewWindow) -> bool {
    w.url().map(|u| u.origin().ascii_serialization() == app_origin()).unwrap_or(false)
}

#[tauri::command]
fn set_activity(w: WebviewWindow, a: Option<Value>) {
    if from_onda(&w) {
        discord::update(a);
    }
}

#[tauri::command]
fn set_now_playing(app: AppHandle, w: WebviewWindow, a: Option<Value>) {
    if !from_onda(&w) {
        return;
    }
    let next = a.as_ref().filter(|v| v.get("title").and_then(|t| t.as_str()).is_some_and(|t| !t.is_empty())).map(|v| Now {
        playing: v.get("playing").and_then(|x| x.as_bool()).unwrap_or(false),
        title: v.get("title").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        artist: v.get("artist").and_then(|x| x.as_str()).unwrap_or("").to_string(),
    });
    {
        let mut s = st();
        if s.now == next {
            return;
        }
        s.now = next;
    }
    update_tray(&app);
    arm_release(&app);
}

#[tauri::command]
fn set_mini_cmd(app: AppHandle, w: WebviewWindow, on: bool) {
    if from_onda(&w) {
        set_mini(&app, on);
    }
}

#[tauri::command]
fn set_close_to_tray(app: AppHandle, w: WebviewWindow, on: bool) {
    if from_onda(&w) {
        st().close_to_tray = on;
    }
    arm_release(&app);
}

#[tauri::command]
fn win_minimize(w: WebviewWindow) {
    let _ = w.minimize();
}

#[tauri::command]
fn win_toggle_maximize(w: WebviewWindow) {
    if w.is_maximized().unwrap_or(false) {
        let _ = w.unmaximize();
    } else {
        let _ = w.maximize();
    }
}

#[tauri::command]
fn win_is_maximized(w: WebviewWindow) -> bool {
    w.is_maximized().unwrap_or(false)
}

#[tauri::command]
fn win_close(w: WebviewWindow) {
    let _ = w.close();
}

#[tauri::command]
async fn install_update(app: AppHandle, w: WebviewWindow, url: String) -> Result<(), String> {
    if !from_onda(&w) {
        return Err("No permitido".into());
    }
    {
        let mut s = st();
        if s.updating {
            return Ok(());
        }
        s.updating = true;
    }
    let w2 = w.clone();
    let r = tauri::async_runtime::spawn_blocking(move || update::download(&url, |pct| {
        let _ = w2.emit("onda:update-progress", pct);
    }))
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    let file = match r {
        Ok(f) => f,
        Err(e) => {
            st().updating = false;
            return Err(e);
        }
    };
    let exe = std::env::current_exe().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    // Con Onda ya cerrada: instalar en silencio y volver a abrirla
    update::run_helper(&[
        // /UPDATE: sin volver a crear accesos directos; /R: abre Onda al terminar
        format!("Start-Process -FilePath {} -ArgumentList '/S','/UPDATE','/R' -Wait", update::psq(&file.to_string_lossy())),
        "Start-Sleep -Seconds 1".into(),
        format!("if (-not (Get-Process -Name 'Onda' -ErrorAction SilentlyContinue)) {{ Start-Process -FilePath {} }}", update::psq(&exe)),
    ]);
    let _ = w.emit("onda:update-progress", 100);
    quit(&app);
    Ok(())
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_win(app)))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, sc, ev| {
                    use tauri_plugin_global_shortcut::{Code, ShortcutState};
                    if ev.state != ShortcutState::Pressed {
                        return;
                    }
                    let cmd = match sc.key {
                        Code::Space => "toggle",
                        Code::ArrowRight => "next",
                        Code::ArrowLeft => "previous",
                        _ => return,
                    };
                    media(app, cmd);
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            set_activity,
            set_now_playing,
            set_mini_cmd,
            set_close_to_tray,
            win_minimize,
            win_toggle_maximize,
            win_is_maximized,
            win_close,
            install_update
        ])
        .setup(|app| {
            let h = app.handle().clone();
            if let Ok(d) = h.path().app_local_data_dir() {
                blocker::init(d);
            }
            migrate_from_electron(&h);
            create_window(&h, true);
            if test_mode().is_none() || std::env::var("ONDA_TEST_RELEASE_S").is_ok() {
                create_tray(&h);
            }
            if test_mode().is_none() {
                // Atajos que funcionan aunque Onda esté detrás (jugando, por ejemplo), para teclados
                // sin teclas multimedia. Si otro programa ya usa uno, se sigue sin él.
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                for k in ["ctrl+alt+space", "ctrl+alt+right", "ctrl+alt+left"] {
                    let _ = h.global_shortcut().register(k);
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("no se pudo abrir Onda");

    app.run(|app, ev| {
        if let RunEvent::ExitRequested { api, code, .. } = ev {
            // Sin ventanas: se cierra, salvo que se haya liberado para ahorrar memoria (sigue en la bandeja)
            let s = st();
            if code.is_none() && s.has_tray && s.close_to_tray && !s.quitting {
                api.prevent_exit();
            } else {
                drop(s);
                discord::stop();
            }
        }
        let _ = app;
    });
}
