// Actualizar la app: baja el instalador nuevo (solo de GitHub, donde se publican las versiones de
// Onda), y con Onda ya cerrada un ayudante oculto lo ejecuta en silencio y la vuelve a abrir.
// El instalador de la app en Rust pesa unos pocos MB, así que ya no hace falta la «actualización
// pequeña» aparte: la completa es igual de pequeña.
use std::io::{Read, Write};
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::time::Duration;

pub const UPDATE_PREFIX: &str = "https://github.com/alegon-cpu/onda-spotify/";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DETACHED_PROCESS: u32 = 0x0000_0008;

/// Baja el instalador a la carpeta temporal y va contando el progreso (0-100, o -1 si no se sabe).
pub fn download(url: &str, mut progress: impl FnMut(i32)) -> Result<std::path::PathBuf, String> {
    if !url.starts_with(UPDATE_PREFIX) {
        return Err("Dirección de descarga no válida.".into());
    }
    let res = ureq::get(url).timeout(Duration::from_secs(600)).call().map_err(|e| format!("No se pudo descargar la app nueva: {e}"))?;
    let total: u64 = res.header("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
    let file = std::env::temp_dir().join("Onda-Setup-update.exe");
    let mut out = std::fs::File::create(&file).map_err(|e| e.to_string())?;
    let mut rd = res.into_reader();
    let mut buf = vec![0u8; 64 * 1024];
    let mut got: u64 = 0;
    let mut last = -2;
    loop {
        let n = rd.read(&mut buf).map_err(|e| format!("No se pudo descargar la app nueva: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        got += n as u64;
        let pct = if total > 0 { ((got * 100) / total) as i32 } else { -1 };
        if pct != last {
            last = pct;
            progress(pct);
        }
    }
    out.flush().map_err(|e| e.to_string())?;
    if total > 0 && got != total {
        return Err("No se pudo descargar la app nueva: la descarga llegó incompleta.".into());
    }
    Ok(file)
}

pub fn psq(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

fn encode(ps: &str) -> String {
    let bytes: Vec<u8> = ps.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    b64(&bytes)
}

fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        s.push(T[(n >> 18) as usize & 63] as char);
        s.push(T[(n >> 12) as usize & 63] as char);
        s.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        s.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    s
}

/// Ayudante oculto: espera a que Onda se cierre del todo y hace lo que se le pida.
/// Lo lanza Windows (WMI) y no Onda, así no muere cuando Onda se cierra (eso era el «bucle de actualizar»).
pub fn run_helper(lines: &[String]) {
    let mut all = vec![
        format!("try {{ Wait-Process -Id {} -Timeout 15 -ErrorAction Stop }} catch {{}}", std::process::id()),
        "try { Get-Process -Name 'Onda' -ErrorAction Stop | Wait-Process -Timeout 10 -ErrorAction Stop } catch {}".to_string(),
    ];
    all.extend_from_slice(lines);
    let ps = all.join("; ");
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    let exe = format!(r"{root}\System32\WindowsPowerShell\v1.0\powershell.exe");
    let cmd = format!("\"{exe}\" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand {}", encode(&ps));
    let via_wmi = format!(
        "$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{{ ShowWindow = [uint16]0 }}; $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{{ CommandLine = {}; ProcessStartupInformation = $s }}; exit $r.ReturnValue",
        psq(&cmd)
    );
    let ok = Command::new(&exe)
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &via_wmi])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if ok {
        return;
    }
    // si WMI no está: suelto, sin ventana
    let _ = Command::new(&exe)
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encode(&ps)])
        .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
        .spawn();
}

#[cfg(test)]
mod tests {
    #[test]
    fn base64() {
        assert_eq!(super::b64(b"Ma"), "TWE=");
        assert_eq!(super::b64(b"Man"), "TWFu");
        assert_eq!(super::b64(b"M"), "TQ==");
    }
}
