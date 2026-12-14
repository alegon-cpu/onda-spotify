package app.onda.mobile;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.widget.RemoteViews;

import java.io.File;
import java.io.FileOutputStream;

/**
 * Widget de la pantalla de inicio: portada, canción y botones anterior / reproducir / siguiente.
 * Lo actualiza MediaService con cada cambio. Con Onda cerrada, tocarlo abre la app.
 */
public class OndaWidget extends AppWidgetProvider {

    private static final String PREFS = "onda_widget";
    private static final String ART_FILE = "widget_art.png";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Bitmap art = null;
        File f = new File(ctx.getFilesDir(), ART_FILE);
        if (f.exists()) art = BitmapFactory.decodeFile(f.getAbsolutePath());
        RemoteViews v = views(ctx, p.getString("title", ""), p.getString("artist", ""), false, art, MediaService.isActive());
        mgr.updateAppWidget(ids, v);
    }

    /** Lo llama MediaService: pinta lo que suena en todos los widgets puestos. */
    static void push(Context ctx, String title, String artist, boolean playing, Bitmap art, boolean live) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, OndaWidget.class));
        // se guarda lo último para pintarlo igual tras reiniciar el móvil
        SharedPreferences.Editor e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        e.putString("title", title).putString("artist", artist).apply();
        if (ids.length == 0) return;
        mgr.updateAppWidget(ids, views(ctx, title, artist, playing, art, live));
    }

    /** Guarda la portada (pequeña) para cuando la app no esté abierta. */
    static void saveArt(Context ctx, Bitmap art) {
        if (art == null) return;
        try (FileOutputStream out = new FileOutputStream(new File(ctx.getFilesDir(), ART_FILE))) {
            Bitmap small = art.getWidth() > 256 ? Bitmap.createScaledBitmap(art, 256, Math.round(art.getHeight() * (256f / art.getWidth())), true) : art;
            small.compress(Bitmap.CompressFormat.PNG, 90, out);
        } catch (Exception ignored) {}
    }

    private static RemoteViews views(Context ctx, String title, String artist, boolean playing, Bitmap art, boolean live) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_onda);
        v.setTextViewText(R.id.w_title, title.isEmpty() ? "Onda" : title);
        v.setTextViewText(R.id.w_artist, title.isEmpty() ? "Toca para abrir" : artist);
        if (art != null) v.setImageViewBitmap(R.id.w_art, art);
        else v.setImageViewResource(R.id.w_art, R.mipmap.ic_launcher);
        v.setImageViewResource(R.id.w_play, playing ? R.drawable.ic_n_pause : R.drawable.ic_n_play);
        v.setContentDescription(R.id.w_play, playing ? "Pausa" : "Reproducir");
        PendingIntent open = PendingIntent.getActivity(
            ctx, 10, new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        v.setOnClickPendingIntent(R.id.w_root, open);
        if (live) {
            // con Onda abierta, los botones mandan la orden directamente (como la notificación)
            v.setOnClickPendingIntent(R.id.w_prev, service(ctx, MediaService.ACTION_PREV, 11));
            v.setOnClickPendingIntent(R.id.w_play, service(ctx, playing ? MediaService.ACTION_PAUSE : MediaService.ACTION_PLAY, 12));
            v.setOnClickPendingIntent(R.id.w_next, service(ctx, MediaService.ACTION_NEXT, 13));
        } else {
            v.setOnClickPendingIntent(R.id.w_prev, open);
            v.setOnClickPendingIntent(R.id.w_play, open);
            v.setOnClickPendingIntent(R.id.w_next, open);
        }
        return v;
    }

    private static PendingIntent service(Context ctx, String action, int code) {
        Intent i = new Intent(ctx, MediaService.class).setAction(action);
        return PendingIntent.getService(ctx, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
