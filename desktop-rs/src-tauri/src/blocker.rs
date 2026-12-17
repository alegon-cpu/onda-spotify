// Bloqueo de anuncios a nivel de red (como antes en la app de PC): solo la lista de anuncios
// (EasyList), guardada en el aparato y renovada cada 3 días. Las listas "completas" gastaban
// bastante más memoria y Onda solo abre YouTube, Deezer y Firebase.
use adblock::request::Request;
use adblock::Engine;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, SystemTime};

const LIST_URL: &str = "https://easylist.to/easylist/easylist.txt";
const LIST_MAX_AGE: Duration = Duration::from_secs(3 * 24 * 60 * 60);

static ENGINE: OnceLock<Engine> = OnceLock::new();

/// Prepara el bloqueador en segundo plano (la ventana no espera por él).
pub fn init(cache_dir: PathBuf) {
    std::thread::spawn(move || {
        let _ = std::fs::create_dir_all(&cache_dir);
        let file = cache_dir.join("adblock-ads.txt");
        let fresh = std::fs::metadata(&file)
            .and_then(|m| m.modified())
            .map(|t| SystemTime::now().duration_since(t).unwrap_or_default() < LIST_MAX_AGE)
            .unwrap_or(false);
        let mut text = if fresh { std::fs::read_to_string(&file).ok() } else { None };
        if text.is_none() {
            if let Ok(r) = ureq::get(LIST_URL).timeout(Duration::from_secs(30)).call() {
                if let Ok(t) = r.into_string() {
                    if t.len() > 10_000 {
                        let _ = std::fs::write(&file, &t);
                        text = Some(t);
                    }
                }
            }
        }
        // sin internet y con una lista vieja: mejor la vieja que ninguna
        let text = text.or_else(|| std::fs::read_to_string(&file).ok());
        if let Some(t) = text {
            let _ = ENGINE.set(Engine::new_with_list_text(t));
        }
    });
}

/// ¿Hay que bloquear esta petición? `kind` es el tipo de recurso ("script", "image", "xhr"…).
pub fn should_block(url: &str, source: &str, kind: &str) -> bool {
    let Some(e) = ENGINE.get() else { return false };
    if !url.starts_with("http") {
        return false;
    }
    match Request::new(url, source, kind, "GET") {
        Ok(r) => e.check_network_request(&r).should_block(),
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn blocks_ads_with_cached_list() {
        let dir = std::path::PathBuf::from(std::env::var("LOCALAPPDATA").unwrap()).join("app.onda.desktop");
        let Ok(t) = std::fs::read_to_string(dir.join("adblock-ads.txt")) else { return };
        let _ = super::ENGINE.set(adblock::Engine::new_with_list_text(t));
        let src = "https://onda-spotify.vercel.app/";
        assert!(super::should_block("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js", src, "script"));
        assert!(super::should_block("https://googleads.g.doubleclick.net/pagead/id", src, "xhr"));
        assert!(!super::should_block("https://www.youtube-nocookie.com/embed/abc", src, "sub_frame"));
        assert!(!super::should_block("https://i.ytimg.com/vi/abc/hqdefault.jpg", src, "image"));
        assert!(!super::should_block("https://api.deezer.com/search?q=a", src, "xhr"));
    }
}
