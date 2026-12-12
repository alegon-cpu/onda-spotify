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
