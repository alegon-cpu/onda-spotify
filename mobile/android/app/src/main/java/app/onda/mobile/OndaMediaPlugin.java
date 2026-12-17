package app.onda.mobile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Puente entre la web de Onda y la música nativa.
 *  - update({...}): la canción, si suena, duración y posición → notificación y pantalla de bloqueo.
 *  - stop(): quita la notificación.
 *  - evento "action" {action: play|pause|next|previous|seekto, positionMs}: botones pulsados.
 *  - evento "background" {hidden}: la app pasa a segundo plano o vuelve.
 */
@CapacitorPlugin(name = "OndaMedia")
public class OndaMediaPlugin extends Plugin {

    private static OndaMediaPlugin current;

    @Override
    public void load() {
        current = this;
    }

    static void emit(String action, long positionMs) {
        OndaMediaPlugin p = current;
        if (p == null) return;
        JSObject d = new JSObject();
        d.put("action", action);
        if (positionMs >= 0) d.put("positionMs", positionMs);
        p.notifyListeners("action", d);
    }

    @PluginMethod
    public void update(PluginCall call) {
        MediaService.Info i = new MediaService.Info();
        i.title = call.getString("title", "");
        i.artist = call.getString("artist", "");
        i.album = call.getString("album", "");
        i.artwork = call.getString("artwork", "");
        i.playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        Double d = call.getDouble("durationMs");
        Double p = call.getDouble("positionMs");
        i.durationMs = d != null ? d.longValue() : 0;
        i.positionMs = p != null ? p.longValue() : 0;
        i.next = call.getString("next", "");
        i.resumeOnPlug = Boolean.TRUE.equals(call.getBoolean("resumeOnPlug", false));
        MediaService.update(getContext(), i);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        MediaService.stop();
        call.resolve();
    }

    private void background(boolean hidden) {
        JSObject d = new JSObject();
        d.put("hidden", hidden);
        notifyListeners("background", d);
    }

    /**
     * Actualizar la app: baja el .apk nuevo (solo de GitHub, el sitio de las versiones de Onda) y abre
     * el instalador de Android, que pide confirmar. Va avisando del progreso con "updateProgress".
     */
    @PluginMethod
    public void installUpdate(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("https://github.com/alegon-cpu/onda-spotify/")) {
            call.reject("Dirección de descarga no válida.");
            return;
        }
        new Thread(() -> {
            try {
                java.io.File dir = new java.io.File(getContext().getCacheDir(), "update");
                dir.mkdirs();
                java.io.File apk = new java.io.File(dir, "Onda.apk");
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new java.io.IOException("HTTP " + c.getResponseCode());
                long total = c.getContentLengthLong();
                long got = 0;
                int lastPct = -1;
                try (java.io.InputStream in = c.getInputStream(); java.io.OutputStream out = new java.io.FileOutputStream(apk)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        got += n;
                        int pct = total > 0 ? (int) (got * 100 / total) : -1;
                        if (pct != lastPct) {
                            lastPct = pct;
                            JSObject d = new JSObject();
                            d.put("pct", pct);
                            notifyListeners("updateProgress", d);
                        }
                    }
                } finally {
                    c.disconnect();
                }
                android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION | android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
                call.resolve();
            } catch (Exception e) {
                call.reject("No se pudo descargar la app nueva: " + e.getMessage());
            }
        }).start();
    }

    /**
     * Aviso normal (no el de la música): p. ej. «X te sigue». Canal propio «Avisos» para que se
     * pueda apagar aparte. Al tocarlo se abre Onda.
     */
    @PluginMethod
    public void notify(PluginCall call) {
        String title = call.getString("title", "Onda");
        String body = call.getString("body", "");
        android.content.Context ctx = getContext();
        android.app.NotificationManager nm = (android.app.NotificationManager) ctx.getSystemService(android.content.Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            call.resolve();
            return;
        }
        String ch = "onda_social";
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O && nm.getNotificationChannel(ch) == null) {
            nm.createNotificationChannel(new android.app.NotificationChannel(ch, "Avisos", android.app.NotificationManager.IMPORTANCE_DEFAULT));
        }
        android.content.Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        android.app.PendingIntent pi = open == null ? null : android.app.PendingIntent.getActivity(ctx, 7, open, android.app.PendingIntent.FLAG_IMMUTABLE | android.app.PendingIntent.FLAG_UPDATE_CURRENT);
        androidx.core.app.NotificationCompat.Builder b = new androidx.core.app.NotificationCompat.Builder(ctx, ch)
            .setSmallIcon(R.drawable.ic_stat_onda)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true);
        if (pi != null) b.setContentIntent(pi);
        try {
            nm.notify((int) (System.currentTimeMillis() % 100000) + 1000, b.build());
        } catch (SecurityException e) {
            // sin permiso de notificaciones: no pasa nada
        }
        call.resolve();
    }

    @Override
    protected void handleOnStop() {
        background(true);
    }

    @Override
    protected void handleOnStart() {
        background(false);
    }

    @Override
    protected void handleOnDestroy() {
        if (current == this) current = null;
    }
}
