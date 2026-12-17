package app.onda.mobile;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Portadas guardadas en el móvil: la biblioteca, las listas y la pantalla de inicio no vuelven a
 * descargar las mismas imágenes (menos datos y menos batería). Hasta ~60 MB; se borran las que
 * hace más tiempo que no se usan. Se conserva al actualizar Onda (la caché normal se vacía).
 */
final class ImageCache {

    private static final long MAX_BYTES = 60L * 1024 * 1024;
    private static final long TRIM_TO = 45L * 1024 * 1024;
    private static final int MAX_FILE = 2 * 1024 * 1024;

    private final File dir;
    private final AtomicInteger writes = new AtomicInteger();

    ImageCache(Context ctx) {
        dir = new File(ctx.getCacheDir(), "onda-img");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
    }

    static boolean handles(Uri u) {
        String host = u.getHost();
        if (host == null || !"https".equals(u.getScheme())) return false;
        return host.endsWith(".dzcdn.net") || host.equals("i.ytimg.com");
    }

    /** null: que la cargue el WebView como siempre. */
    WebResourceResponse get(WebResourceRequest req) {
        if (!"GET".equals(req.getMethod())) return null;
        String url = req.getUrl().toString();
        File f = new File(dir, key(url));
        try {
            if (f.isFile() && f.length() > 0) {
                //noinspection ResultOfMethodCallIgnored
                f.setLastModified(System.currentTimeMillis());
                return response(new FileInputStream(f));
            }
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(10_000);
            c.setReadTimeout(15_000);
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) OndaApp");
            try {
                if (c.getResponseCode() != 200) return null;
                String type = c.getContentType();
                if (type == null || !type.startsWith("image/")) return null;
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) {
                    byte[] b = new byte[16 * 1024];
                    int n;
                    while ((n = in.read(b)) > 0) {
                        buf.write(b, 0, n);
                        if (buf.size() > MAX_FILE) return null;
                    }
                }
                byte[] data = buf.toByteArray();
                File tmp = new File(dir, f.getName() + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(data);
                }
                //noinspection ResultOfMethodCallIgnored
                tmp.renameTo(f);
                if (writes.incrementAndGet() % 40 == 0) trim();
                return response(new ByteArrayInputStream(data));
            } finally {
                c.disconnect();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static WebResourceResponse response(InputStream in) {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "max-age=2592000");
        // el tipo exacto (jpeg, webp…) lo detecta el WebView por el contenido
        return new WebResourceResponse("image/jpeg", null, 200, "OK", h, in);
    }

    private void trim() {
        File[] all = dir.listFiles();
        if (all == null) return;
        long total = 0;
        for (File f : all) total += f.length();
        if (total <= MAX_BYTES) return;
        Arrays.sort(all, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (File f : all) {
            if (total <= TRIM_TO) break;
            total -= f.length();
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private static String key(String url) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] d = md.digest(url.getBytes("UTF-8"));
            StringBuilder s = new StringBuilder();
            for (byte b : d) s.append(String.format("%02x", b));
            return s.toString();
        } catch (Exception e) {
            return Integer.toHexString(url.hashCode());
        }
    }
}
