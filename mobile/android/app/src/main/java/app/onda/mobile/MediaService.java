package app.onda.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Servicio en primer plano de la música: mantiene Onda viva con la app cerrada o la pantalla
 * bloqueada y pone la canción, con sus botones, en la barra de notificaciones y en la pantalla de
 * bloqueo. Los botones se mandan a la web a través de OndaMediaPlugin.
 */
public class MediaService extends Service {

    static final String ACTION_UPDATE = "app.onda.mobile.UPDATE";
    static final String ACTION_PLAY = "app.onda.mobile.PLAY";
    static final String ACTION_PAUSE = "app.onda.mobile.PAUSE";
    static final String ACTION_NEXT = "app.onda.mobile.NEXT";
    static final String ACTION_PREV = "app.onda.mobile.PREV";

    private static final String CHANNEL = "onda_playback";
    private static final int NOTIF_ID = 1;
    /** En pausa tanto tiempo, la notificación se quita y Android ya puede dormir la app. */
    private static final long IDLE_STOP_MS = 5 * 60 * 1000;

    /** Lo que suena ahora (lo rellena el plugin). */
    static class Info {
        String title = "";
        String artist = "";
        String album = "";
        String artwork = "";
        boolean playing;
        long durationMs;
        long positionMs;
        /** lo que viene en la cola (hasta 3 líneas), para el widget grande */
        String next = "";
        /** volver a sonar al conectar los cascos (si se paró al quitarlos) */
        boolean resumeOnPlug;
    }

    private static MediaService instance;
    private static final Info pending = new Info();

    static boolean isActive() {
        return instance != null;
    }

    static boolean isPlaying() {
        return instance != null && instance.cur.playing;
    }

    /** Llamado por el plugin con cada cambio. Arranca el servicio si hace falta. */
    static void update(Context ctx, Info info) {
        synchronized (pending) {
            copy(info, pending);
        }
        if (instance != null) {
            instance.apply();
            return;
        }
        if (!info.playing) return; // no se arranca solo para enseñar una pausa
        Intent i = new Intent(ctx, MediaService.class).setAction(ACTION_UPDATE);
        try {
            androidx.core.content.ContextCompat.startForegroundService(ctx, i);
        } catch (Exception ignored) {
            // Android no deja arrancarlo desde segundo plano: se arrancará al volver a la app.
        }
    }

    static void stop() {
        if (instance != null) instance.shutdown();
    }

    private static void copy(Info a, Info b) {
        b.title = a.title;
        b.artist = a.artist;
        b.album = a.album;
        b.artwork = a.artwork;
        b.playing = a.playing;
        b.durationMs = a.durationMs;
        b.positionMs = a.positionMs;
        b.next = a.next;
        b.resumeOnPlug = a.resumeOnPlug;
    }

    private MediaSessionCompat session;
    private final Info cur = new Info();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private PowerManager.WakeLock wake;
    private WifiManager.WifiLock wifi;
    private String artUrl = "";
    private Bitmap art;
    private boolean foreground;
    private final Runnable idleStop = this::shutdown;
    /** cuándo se paró la música por quitar los cascos (0: no se paró así) */
    private long noisyAt;
    private static final long REPLUG_MS = 10 * 60 * 1000;

    // Al quitar los cascos (o desconectarse los de Bluetooth) la música se para, como en las apps de música
    private final android.content.BroadcastReceiver noisy = new android.content.BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            if (!android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction())) return;
            pauseByOutput();
        }
    };
    // Al volver a conectarlos: sigue sonando, si así lo quieres (Ajustes) y no hace mucho que se quitaron
    private final android.media.AudioDeviceCallback devices = new android.media.AudioDeviceCallback() {
        @Override
        public void onAudioDevicesAdded(android.media.AudioDeviceInfo[] added) {
            if (noisyAt == 0 || cur.playing || !cur.resumeOnPlug) return;
            if (SystemClock.elapsedRealtime() - noisyAt > REPLUG_MS) {
                noisyAt = 0;
                return;
            }
            for (android.media.AudioDeviceInfo d : added) {
                if (!d.isSink()) continue;
                int t = d.getType();
                boolean phones =
                    t == android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                    t == android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                    t == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                    t == android.media.AudioDeviceInfo.TYPE_USB_HEADSET ||
                    (Build.VERSION.SDK_INT >= 31 && t == android.media.AudioDeviceInfo.TYPE_BLE_HEADSET);
                if (phones) {
                    noisyAt = 0;
                    OndaMediaPlugin.emit("play", -1);
                    return;
                }
            }
        }

        // Al apagar o desconectar los cascos, el altavoz Bluetooth, el coche… (aunque Android no
        // avise de «ruido», como al pasar de unos cascos a otros) la música se para
        @Override
        public void onAudioDevicesRemoved(android.media.AudioDeviceInfo[] removed) {
            if (!cur.playing) return;
            for (android.media.AudioDeviceInfo d : removed) {
                if (d.isSink() && external(d.getType())) {
                    pauseByOutput();
                    return;
                }
            }
        }
    };

    /** Salidas que no son el propio móvil (cascos, Bluetooth, USB, coche, tele…). */
    private static boolean external(int t) {
        return t != android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER &&
            t != android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE &&
            t != android.media.AudioDeviceInfo.TYPE_TELEPHONY &&
            t != android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO &&
            t != android.media.AudioDeviceInfo.TYPE_REMOTE_SUBMIX &&
            t != android.media.AudioDeviceInfo.TYPE_UNKNOWN;
    }

    private void pauseByOutput() {
        if (!cur.playing) return;
        noisyAt = SystemClock.elapsedRealtime();
        OndaMediaPlugin.emit("pause", -1);
    }

    // Al cambiar a mano por dónde sale el sonido (de unos cascos a otros, o de los cascos al
    // altavoz) también se para. Conectar unos cascos con la música en el altavoz no la para.
    private android.media.MediaRouter router;
    private android.media.MediaRouter.RouteInfo lastRoute;
    private final android.media.MediaRouter.SimpleCallback routes = new android.media.MediaRouter.SimpleCallback() {
        @Override
        public void onRouteSelected(android.media.MediaRouter r, int type, android.media.MediaRouter.RouteInfo info) {
            if ((type & android.media.MediaRouter.ROUTE_TYPE_LIVE_AUDIO) == 0) return;
            android.media.MediaRouter.RouteInfo before = lastRoute;
            lastRoute = info;
            if (before != null && before != info && before != r.getDefaultRoute()) pauseByOutput();
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Reproducción", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("La canción que suena y sus controles");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        session = new MediaSessionCompat(this, "Onda");
        session.setCallback(
            new MediaSessionCompat.Callback() {
                @Override
                public void onPlay() {
                    OndaMediaPlugin.emit("play", -1);
                }

                @Override
                public void onPause() {
                    OndaMediaPlugin.emit("pause", -1);
                }

                @Override
                public void onSkipToNext() {
                    OndaMediaPlugin.emit("next", -1);
                }

                @Override
                public void onSkipToPrevious() {
                    OndaMediaPlugin.emit("previous", -1);
                }

                @Override
                public void onSeekTo(long pos) {
                    OndaMediaPlugin.emit("seekto", pos);
                }

                @Override
                public void onStop() {
                    OndaMediaPlugin.emit("pause", -1);
                }
            }
        );
        session.setSessionActivity(openApp());
        session.setActive(true);
        androidx.core.content.ContextCompat.registerReceiver(
            this,
            noisy,
            new android.content.IntentFilter(android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY),
            androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED
        );
        android.media.AudioManager am = getSystemService(android.media.AudioManager.class);
        if (am != null) am.registerAudioDeviceCallback(devices, main);
        router = getSystemService(android.media.MediaRouter.class);
        if (router != null) {
            lastRoute = router.getSelectedRoute(android.media.MediaRouter.ROUTE_TYPE_LIVE_AUDIO);
            router.addCallback(android.media.MediaRouter.ROUTE_TYPE_LIVE_AUDIO, routes);
        }
        PowerManager pm = getSystemService(PowerManager.class);
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Onda:musica");
        wake.setReferenceCounted(false);
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null) {
            // Solo que el Wi-Fi no se duerma con la pantalla apagada (como las apps de música). El modo
            // «baja latencia» de antes quitaba el ahorro del Wi-Fi con la app abierta y gastaba más.
            wifi = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Onda:musica");
            wifi.setReferenceCounted(false);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String a = intent != null ? intent.getAction() : null;
        if (ACTION_PLAY.equals(a)) OndaMediaPlugin.emit("play", -1);
        else if (ACTION_PAUSE.equals(a)) OndaMediaPlugin.emit("pause", -1);
        else if (ACTION_NEXT.equals(a)) OndaMediaPlugin.emit("next", -1);
        else if (ACTION_PREV.equals(a)) OndaMediaPlugin.emit("previous", -1);
        apply();
        return START_NOT_STICKY;
    }

    /** Pasa lo último que mandó la web a la sesión y a la notificación. */
    private void apply() {
        main.post(() -> {
            synchronized (pending) {
                copy(pending, cur);
            }
            MediaMetadataCompat.Builder md = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, cur.title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, cur.artist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, cur.album)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, cur.durationMs > 0 ? cur.durationMs : -1);
            if (art != null && cur.artwork.equals(artUrl)) md.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, art);
            session.setMetadata(md.build());
            session.setPlaybackState(
                new PlaybackStateCompat.Builder()
                    .setActions(
                        PlaybackStateCompat.ACTION_PLAY |
                        PlaybackStateCompat.ACTION_PAUSE |
                        PlaybackStateCompat.ACTION_PLAY_PAUSE |
                        PlaybackStateCompat.ACTION_SKIP_TO_NEXT |
                        PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS |
                        PlaybackStateCompat.ACTION_SEEK_TO |
                        PlaybackStateCompat.ACTION_STOP
                    )
                    .setState(
                        cur.playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                        cur.positionMs,
                        cur.playing ? 1f : 0f,
                        SystemClock.elapsedRealtime()
                    )
                    .build()
            );

            Notification n = build();
            if (!foreground) {
                ServiceCompat.startForeground(
                    this,
                    NOTIF_ID,
                    n,
                    Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0
                );
                foreground = true;
            } else {
                getSystemService(NotificationManager.class).notify(NOTIF_ID, n);
            }

            if (cur.playing) {
                main.removeCallbacks(idleStop);
                if (!wake.isHeld()) wake.acquire();
                if (wifi != null && !wifi.isHeld()) wifi.acquire();
            } else {
                if (wake.isHeld()) wake.release();
                if (wifi != null && wifi.isHeld()) wifi.release();
                main.removeCallbacks(idleStop);
                // parada por quitar los cascos: se espera lo que dura «volver a sonar al conectarlos»
                main.postDelayed(idleStop, noisyAt > 0 ? REPLUG_MS : IDLE_STOP_MS);
            }
            loadArt(cur.artwork);
            if (cur.playing) noisyAt = 0;
            OndaWidget.push(this, cur.title, cur.artist, cur.playing, art != null && cur.artwork.equals(artUrl) ? art : null, true, cur.next);
        });
    }

    private Notification build() {
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_onda)
            .setContentTitle(cur.title)
            .setContentText(cur.artist)
            .setSubText(cur.album)
            .setContentIntent(openApp())
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(cur.playing)
            .setDeleteIntent(action(ACTION_PAUSE, 9))
            .addAction(R.drawable.ic_n_prev, "Anterior", action(ACTION_PREV, 1))
            .addAction(
                cur.playing ? R.drawable.ic_n_pause : R.drawable.ic_n_play,
                cur.playing ? "Pausa" : "Reproducir",
                action(cur.playing ? ACTION_PAUSE : ACTION_PLAY, 2)
            )
            .addAction(R.drawable.ic_n_next, "Siguiente", action(ACTION_NEXT, 3))
            .setStyle(
                new androidx.media.app.NotificationCompat.MediaStyle()
                    .setMediaSession(session.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
            );
        if (art != null && cur.artwork.equals(artUrl)) b.setLargeIcon(art);
        return b.build();
    }

    private PendingIntent action(String a, int code) {
        Intent i = new Intent(this, MediaService.class).setAction(a);
        return PendingIntent.getService(this, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private PendingIntent openApp() {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Descarga la portada (una vez por canción) y vuelve a pintar la notificación. */
    private void loadArt(String url) {
        if (url == null || url.isEmpty() || url.equals(artUrl)) return;
        artUrl = url;
        art = null;
        io.execute(() -> {
            Bitmap bmp = null;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                try (InputStream in = c.getInputStream()) {
                    bmp = BitmapFactory.decodeStream(in);
                }
                if (bmp != null && bmp.getWidth() > 512) {
                    int h = Math.round(bmp.getHeight() * (512f / bmp.getWidth()));
                    bmp = Bitmap.createScaledBitmap(bmp, 512, h, true);
                }
            } catch (Exception ignored) {}
            final Bitmap res = bmp;
            main.post(() -> {
                if (!url.equals(artUrl) || res == null || instance == null) return;
                art = res;
                OndaWidget.saveArt(this, res);
                apply();
            });
        });
    }

    private void shutdown() {
        main.removeCallbacks(idleStop);
        // el widget se queda con la última canción, y sus botones abren Onda
        OndaWidget.push(this, cur.title, cur.artist, false, art, false, cur.next);
        if (wake.isHeld()) wake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        foreground = false;
        stopSelf();
        MainActivity.dropOrphan();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Al quitar Onda de recientes se cierra del todo: música, notificación y página.
        // (Para dejarla sonando de fondo basta con salir con el botón de inicio.)
        shutdown();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        instance = null;
        try {
            unregisterReceiver(noisy);
        } catch (Exception ignored) {}
        android.media.AudioManager am = getSystemService(android.media.AudioManager.class);
        if (am != null) am.unregisterAudioDeviceCallback(devices);
        if (router != null) router.removeCallback(routes);
        main.removeCallbacksAndMessages(null);
        io.shutdownNow();
        if (wake.isHeld()) wake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        session.setActive(false);
        session.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
