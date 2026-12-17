// Discord Rich Presence: muestra en tu perfil de Discord la canción que suena en Onda
// ("Escuchando Onda", con portada, artista y barra de tiempo). Solo funciona si Discord está abierto.
// Habla con Discord directamente por su tubería local (\\.\pipe\discord-ipc-N), sin librerías.
use serde_json::{json, Value};
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

// ID de la aplicación "Onda" creada en https://discord.com/developers/applications
const CLIENT_ID: &str = "1581366469105549404";
const ICON: &str = "https://onda-spotify.vercel.app/pwa-512x512.png";

enum Msg {
    Update(Option<Value>),
    Stop,
}

static TX: LazyLock<Mutex<Option<Sender<Msg>>>> = LazyLock::new(|| Mutex::new(None));
static LAST: LazyLock<Mutex<(String, i64)>> = LazyLock::new(|| Mutex::new((String::new(), 0)));

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn cut(s: &str, n: usize) -> String {
    if s.chars().count() > n {
        let mut t: String = s.chars().take(n - 1).collect();
        t.push('…');
        t
    } else {
        s.to_string()
    }
}

/// Recibe el estado del reproductor desde la ventana (solo se reenvía si cambia algo o hay un salto).
pub fn update(a: Option<Value>) {
    let a = a.filter(|v| v.is_object());
    let s = |k: &str| a.as_ref().and_then(|v| v.get(k)).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let playing = a.as_ref().and_then(|v| v.get("playing")).and_then(|v| v.as_bool()).unwrap_or(false);
    let pos = a.as_ref().and_then(|v| v.get("positionMs")).and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
    let key = if a.is_some() { format!("{}|{}|{}", playing, s("title"), s("artist")) } else { String::new() };
    let start = if a.is_some() { now_ms() - pos } else { 0 };
    {
        let mut last = LAST.lock().unwrap();
        if key == last.0 && (start - last.1).abs() < 4000 {
            return;
        }
        *last = (key, start);
    }
    send(Msg::Update(a));
}

pub fn stop() {
    send(Msg::Stop);
}

fn send(m: Msg) {
    let mut tx = TX.lock().unwrap();
    if tx.is_none() {
        let (t, rx) = channel::<Msg>();
        std::thread::spawn(move || worker(rx));
        *tx = Some(t);
    }
    if let Some(t) = tx.as_ref() {
        let _ = t.send(m);
    }
}

struct Conn(File);

impl Conn {
    fn open() -> Option<Conn> {
        for i in 0..10 {
            if let Ok(f) = OpenOptions::new().read(true).write(true).open(format!(r"\\.\pipe\discord-ipc-{i}")) {
                let mut c = Conn(f);
                if c.frame(0, &json!({ "v": 1, "client_id": CLIENT_ID })).is_ok() && c.read().is_ok() {
                    return Some(c);
                }
            }
        }
        None
    }
    fn frame(&mut self, op: u32, v: &Value) -> std::io::Result<()> {
        let body = serde_json::to_vec(v)?;
        let mut buf = Vec::with_capacity(8 + body.len());
        buf.extend_from_slice(&op.to_le_bytes());
        buf.extend_from_slice(&(body.len() as u32).to_le_bytes());
        buf.extend_from_slice(&body);
        self.0.write_all(&buf)?;
        self.0.flush()
    }
    fn read(&mut self) -> std::io::Result<Value> {
        let mut h = [0u8; 8];
        self.0.read_exact(&mut h)?;
        let len = u32::from_le_bytes([h[4], h[5], h[6], h[7]]) as usize;
        let mut b = vec![0u8; len.min(1 << 20)];
        self.0.read_exact(&mut b)?;
        Ok(serde_json::from_slice(&b).unwrap_or(Value::Null))
    }
    fn set(&mut self, activity: Value) -> std::io::Result<()> {
        let nonce = format!("{}", now_ms());
        self.frame(1, &json!({ "cmd": "SET_ACTIVITY", "args": { "pid": std::process::id(), "activity": activity }, "nonce": nonce }))?;
        self.read().map(|_| ())
    }
}

fn activity(a: &Option<Value>) -> Value {
    let Some(a) = a else { return Value::Null };
    if !a.get("playing").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Value::Null;
    }
    let s = |k: &str| a.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let pos = a.get("positionMs").and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
    let dur = a.get("durationMs").and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
    let start = now_ms() - pos;
    let title = cut(&s("title"), 120);
    let artist = cut(&s("artist"), 120);
    let cover = s("cover");
    let album = s("album");
    let url = s("url");
    let mut timestamps = json!({ "start": start });
    if dur > 0 {
        timestamps["end"] = json!(start + dur);
    }
    let mut act = json!({
        "type": 2, // "Escuchando"
        "name": "Onda",
        "details": if title.is_empty() { "Música".to_string() } else { title.clone() },
        "status_display_type": 2, // en la lista de miembros se ve el título de la canción
        "timestamps": timestamps,
        "assets": {
            "large_image": if cover.starts_with("https://") { cover } else { ICON.to_string() },
            "large_text": cut(if album.is_empty() { &title } else { &album }, 120),
            "small_image": ICON,
            "small_text": "Onda",
        },
    });
    if !artist.is_empty() {
        act["state"] = json!(artist);
    }
    if url.starts_with("https://") {
        act["buttons"] = json!([{ "label": "Escuchar en Onda", "url": url }]);
    }
    act
}

fn worker(rx: std::sync::mpsc::Receiver<Msg>) {
    let mut conn: Option<Conn> = None;
    let mut pending: Option<Option<Value>> = None;
    // con Discord cerrado se reintenta cada vez más espaciado (de 30 s a 5 min)
    let mut retry_ms: u64 = 30_000;
    let mut next_try = Instant::now();
    loop {
        let wait = if pending.is_some() {
            next_try.saturating_duration_since(Instant::now()).max(Duration::from_millis(600))
        } else {
            Duration::from_secs(3600)
        };
        match rx.recv_timeout(wait) {
            Ok(Msg::Update(a)) => {
                pending = Some(a);
                // se juntan los cambios seguidos (600 ms)
                while let Ok(m) = rx.recv_timeout(Duration::from_millis(600)) {
                    match m {
                        Msg::Update(a) => pending = Some(a),
                        Msg::Stop => return finish(conn),
                    }
                }
            }
            Ok(Msg::Stop) => return finish(conn),
            Err(RecvTimeoutError::Disconnected) => return finish(conn),
            Err(RecvTimeoutError::Timeout) => {}
        }
        let Some(a) = pending.as_ref() else { continue };
        if Instant::now() < next_try {
            continue;
        }
        if conn.is_none() {
            conn = Conn::open();
            if conn.is_none() {
                next_try = Instant::now() + Duration::from_millis(retry_ms);
                retry_ms = (retry_ms * 2).min(300_000);
                continue;
            }
            retry_ms = 30_000;
        }
        let act = activity(a);
        if conn.as_mut().map(|c| c.set(act)).transpose().is_err() {
            conn = None; // Discord se cerró: se reintenta más tarde
            next_try = Instant::now() + Duration::from_millis(retry_ms);
            continue;
        }
        pending = None;
    }
}

fn finish(conn: Option<Conn>) {
    if let Some(mut c) = conn {
        let _ = c.set(Value::Null);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Solo el saludo con Discord (no cambia tu estado). Se ejecuta a mano: cargo test -- --ignored
    #[test]
    #[ignore]
    fn handshake() {
        for i in 0..10 {
            if let Ok(f) = OpenOptions::new().read(true).write(true).open(format!(r"\\.\pipe\discord-ipc-{i}")) {
                let mut c = super::Conn(f);
                c.frame(0, &json!({ "v": 1, "client_id": CLIENT_ID })).unwrap();
                let r = c.read().unwrap();
                println!("respuesta: cmd={} evt={}", r["cmd"], r["evt"]);
                assert_eq!(r["evt"], "READY");
                return;
            }
        }
        panic!("Discord no está abierto");
    }
}
