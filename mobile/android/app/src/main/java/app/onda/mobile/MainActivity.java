package app.onda.mobile;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

public class MainActivity extends BridgeActivity {

    // Servidores de anuncios: sus peticiones se cortan.
    private static final String[] AD_HOSTS = {
        "doubleclick.net",
        "googlesyndication.com",
        "googleadservices.com",
        "imasdk.googleapis.com",
        "googletagservices.com",
    };
    // Rutas de anuncios dentro de youtube.com / youtube-nocookie.com.
    private static final String[] AD_PATHS = { "/pagead/", "/api/stats/ads", "/ptracking", "/get_midroll_info", "/youtubei/v1/log_event" };

    /**
     * Página que sigue sonando sin ventana después de quitar Onda de recientes (o salir con atrás).
     * Al volver a abrir Onda le pasa la canción a la nueva y se cierra.
     */
    private static Bridge orphan;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Música en segundo plano, notificación y pantalla de bloqueo
        registerPlugin(OndaMediaPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        letScreenSleep();
        // Atrás: cierra lo abierto o vuelve a la pantalla anterior; en Inicio, Onda pasa a segundo plano
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null) {
                    moveTaskToBack(true);
                    return;
                }
                final WebView wv = bridge.getWebView();
                wv.evaluateJavascript("window.__ondaBack ? window.__ondaBack() : 0", (v) -> {
                    if ("1".equals(v)) return;
                    if (wv.canGoBack()) wv.goBack();
                    else moveTaskToBack(true);
                });
            }
        });
        // Android 13+: permiso para enseñar la canción en la barra de notificaciones
        if (android.os.Build.VERSION.SDK_INT >= 33
            && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { android.Manifest.permission.POST_NOTIFICATIONS }, 7);
        }
    }

    /** Enlace de Onda con el que se ha abierto la app (canción, sala o perfil), o null. */
    private static String ondaLink(android.content.Intent i) {
        if (i == null || !android.content.Intent.ACTION_VIEW.equals(i.getAction()) || i.getData() == null) return null;
        android.net.Uri u = i.getData();
        String host = u.getHost();
        if (!"https".equals(u.getScheme()) || u.getQuery() == null) return null;
        if (!"onda-app.vercel.app".equals(host) && !"onda-spotify.vercel.app".equals(host)) return null;
        // la app funciona siempre en la dirección de antes (ahí están sus datos): se cambia el host
        return u.buildUpon().authority("onda-spotify.vercel.app").build().toString();
    }

    /** Con Onda ya abierta: la página recoge el enlace sin recargarse (la música no se corta). */
    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        String link = ondaLink(intent);
        if (link == null || bridge == null) return;
        String js = "window.__ondaOpen ? window.__ondaOpen(" + org.json.JSONObject.quote(link) + ") : 0";
        bridge.getWebView().evaluateJavascript(js, null);
    }

    /** Recién abierta con un enlace: se carga esa dirección en vez de la de siempre. */
    private void openLaunchLink() {
        String link = ondaLink(getIntent());
        if (link != null && bridge != null) bridge.getWebView().loadUrl(link);
    }

    @Override
    protected void load() {
        final Bridge old = orphan;
        if (old == null) {
            super.load();
            enableAdblock();
            alwaysFresh();
            openLaunchLink();
            return;
        }
        orphan = null;
        final boolean[] done = { false };
        Runnable start = () -> {
            if (done[0]) return;
            done[0] = true;
            old.onDestroy(); // la página vieja ya guardó dónde iba y se ha parado
            super.load();
            enableAdblock();
            alwaysFresh();
            openLaunchLink();
        };
        old.getWebView().evaluateJavascript("window.__ondaHandoff ? window.__ondaHandoff() : 0", (v) -> start.run());
        new Handler(Looper.getMainLooper()).postDelayed(start, 1500);
    }

    @Override
    public void onDestroy() {
        // Se sale con «atrás» pero está sonando: la página se queda viva y la música sigue.
        // Si se quita de recientes, MediaService.onTaskRemoved lo cierra todo (también esta página).
        if (isFinishing() && bridge != null && MediaService.isPlaying()) {
            orphan = bridge;
            bridge = null;
        } else if (isFinishing()) {
            // En pausa: sin página no hay quien obedezca a la notificación, así que se quita
            MediaService.stop();
        }
        super.onDestroy();
    }

    /** La música se ha parado del todo: se cierra también la página que seguía sonando. */
    static void dropOrphan() {
        if (orphan == null) return;
        Bridge b = orphan;
        orphan = null;
        b.onDestroy();
    }

    /**
     * La pantalla se apaga sola como en cualquier app (según el tiempo de pantalla del móvil).
     * Android deja la pantalla encendida mientras suena un vídeo, y la música de Onda sale de un
     * vídeo de YouTube que no se ve: para eso mete en el WebView una vista que pide «no apagar la
     * pantalla». Aquí, en cuanto aparece, se le quita esa petición. La música sigue sonando con la
     * pantalla apagada (eso lo lleva el servicio de música).
     */
    private void letScreenSleep() {
        if (getBridge() == null) return;
        WebView wv = getBridge().getWebView();
        wv.setKeepScreenOn(false);
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        wv.setOnHierarchyChangeListener(new android.view.ViewGroup.OnHierarchyChangeListener() {
            @Override
            public void onChildViewAdded(android.view.View parent, android.view.View child) {
                child.setKeepScreenOn(false);
                // la petición llega justo después de añadir la vista
                parent.post(() -> child.setKeepScreenOn(false));
            }

            @Override
            public void onChildViewRemoved(android.view.View parent, android.view.View child) {}
        });
    }

    /**
     * La app carga siempre la última versión publicada de Onda: quita la caché sin conexión de la web
     * (que podía dejar abierta una versión vieja) y, al instalar una versión nueva del .apk, la caché.
     */
    private void alwaysFresh() {
        WebView webView = getBridge().getWebView();
        android.content.SharedPreferences prefs = getSharedPreferences("onda", MODE_PRIVATE);
        int code = 0;
        try {
            code = (int) androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(getPackageManager().getPackageInfo(getPackageName(), 0));
        } catch (Exception ignored) {}
        boolean fresh = prefs.getInt("version", -1) != code;
        if (fresh) {
            webView.clearCache(true);
            prefs.edit().putInt("version", code).apply();
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            String js =
                "(function(){if(!navigator.serviceWorker)return;" +
                "navigator.serviceWorker.getRegistrations().then(function(rs){if(!rs.length)return;" +
                "Promise.all(rs.map(function(r){return r.unregister();}))" +
                ".then(function(){return self.caches?caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k);}));}):0;})" +
                ".then(function(){location.reload();});});})();";
            Set<String> origins = new HashSet<>();
            origins.add("https://onda-spotify.vercel.app");
            WebViewCompat.addDocumentStartJavaScript(webView, js, origins);
        }
        if (fresh) webView.reload(); // la primera carga pudo salir de la caché vieja
    }

    private void enableAdblock() {
        Bridge bridge = getBridge();
        WebView webView = bridge.getWebView();

        final ImageCache images = new ImageCache(getApplicationContext());
        webView.setWebViewClient(
            new BridgeWebViewClient(bridge) {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    if (isAd(request.getUrl().getHost(), request.getUrl().getPath())) {
                        return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                    }
                    // portadas: desde el móvil si ya se bajaron
                    if (ImageCache.handles(request.getUrl())) {
                        WebResourceResponse r = images.get(request);
                        if (r != null) return r;
                    }
                    return super.shouldInterceptRequest(view, request);
                }
            }
        );

        // Script que quita los anuncios dentro del reproductor de YouTube (también en el iframe).
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            try (InputStream in = getAssets().open("yt-adblock.js")) {
                String script = new String(in.readAllBytes(), StandardCharsets.UTF_8);
                Set<String> origins = new HashSet<>();
                origins.add("https://www.youtube-nocookie.com");
                origins.add("https://www.youtube.com");
                origins.add("https://m.youtube.com");
                WebViewCompat.addDocumentStartJavaScript(webView, script, origins);
            } catch (Exception ignored) {}
            // Volumen por encima del 100 % (hasta 200 %)
            try (InputStream in = getAssets().open("yt-boost.js")) {
                String script = new String(in.readAllBytes(), StandardCharsets.UTF_8);
                Set<String> origins = new HashSet<>();
                origins.add("https://www.youtube-nocookie.com");
                origins.add("https://www.youtube.com");
                origins.add("https://m.youtube.com");
                WebViewCompat.addDocumentStartJavaScript(webView, script, origins);
            } catch (Exception ignored) {}
        }
    }

    private static boolean isAd(String host, String path) {
        if (host == null) return false;
        for (String h : AD_HOSTS) {
            if (host.equals(h) || host.endsWith("." + h)) return true;
        }
        if (path != null && (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com"))) {
            for (String p : AD_PATHS) {
                if (path.startsWith(p)) return true;
            }
        }
        return false;
    }
}
