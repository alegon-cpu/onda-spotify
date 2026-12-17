import { useRef, useState, type ReactNode } from 'react';
import { InstallButton } from '../components/InstallSection';
import { clearCaches, clearHistory, exportData, favoritesStore, importData, playlistsStore, playsStore, settingsStore, updateSettings, useStore } from '../lib/store';
import { apiKeyFromEnv } from '../lib/youtube';
import { canEq } from '../hooks/usePlayer';
import { askNotifyPermission, canNotify } from '../lib/notify';
import { appAtLeast, desktop, isDesktopApp, isIOS, isMobile, isStandalone, isNativeApp, isAndroid } from '../lib/device';
import { nativeMedia } from '../lib/nativeMedia';
import { buildHome } from '../lib/recs';
import type { Visualizer as VisualizerKind } from '../lib/types';
import { Visualizer } from '../components/Visualizer';
import { fmtNum } from '../lib/format';
import { ACCENTS } from '../lib/theme';
import { AccountCard } from '../components/Account';
import { useAccount } from '../lib/cloud';
import { syncStatus } from '../lib/sync';
import { useSyncExternalStore } from 'react';
import { checkForUpdate } from '../components/UpdatePrompt';
import { applyLang, currentLang } from '../lib/i18n';

function SyncBadge() {
  const st = useSyncExternalStore(syncStatus.subscribe, syncStatus.get);
  const label = st === 'syncing' ? 'Guardando…' : st === 'error' ? 'Sin conexión: se guardará luego' : st === 'ok' ? 'Al día' : 'Conectando…';
  return <span className={`sync-badge ${st}`}>{label}</span>;
}


function Row({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <div>
        <div className="set-title">{title}</div>
        {desc && <div className="muted small">{desc}</div>}
      </div>
      <div className="set-ctrl">{children}</div>
    </div>
  );
}

/** Ecualizador sencillo: graves y agudos, con unos ajustes rápidos. */
const EQ_PRESETS: [string, number, number][] = [
  ['Normal', 0, 0],
  ['Más graves', 6, 0],
  ['Voces claras', -2, 4],
  ['Más agudos', 0, 6],
];
function EqRow({ bass, treble }: { bass: number; treble: number }) {
  const slider = (label: string, v: number, key: 'eqBass' | 'eqTreble') => (
    <label className="eq-slider">
      <span>{label}</span>
      <input type="range" min={-12} max={12} step={1} value={v} onChange={(e) => updateSettings({ [key]: Number(e.target.value) })} aria-label={label} />
      <span className="eq-val">{v > 0 ? `+${v}` : v} dB</span>
    </label>
  );
  return (
    <Row title="Ecualizador" desc="Sube o baja los graves y los agudos.">
      <div className="eq-box">
        <div className="seg">
          {EQ_PRESETS.map(([l, b, t]) => (
            <button key={l} className={bass === b && treble === t ? 'on' : ''} onClick={() => updateSettings({ eqBass: b, eqTreble: t })}>
              {l}
            </button>
          ))}
        </div>
        {slider('Graves', bass, 'eqBass')}
        {slider('Agudos', treble, 'eqTreble')}
      </div>
    </Row>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} className={`toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

export function SettingsView() {
  const [checking, setChecking] = useState(false);
  // en Android (app) el permiso ya está; en el navegador hay que haberlo dado
  const [notifyGranted, setNotifyGranted] = useState(() => !('Notification' in window) || Notification.permission === 'granted' || (isNativeApp && isAndroid));
  const s = useStore(settingsStore);
  const plays = useStore(playsStore);
  const favs = useStore(favoritesStore);
  const lists = useStore(playlistsStore);
  const account = useAccount();
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const flash = (m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg(null), 3000);
  };

  const download = () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `onda-copia-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  return (
    <div className="settings">
      <h1>Ajustes</h1>
      {msg && <div className="flash">{msg}</div>}

      <section className="set-group">
        <h3>Perfil</h3>
        <AccountCard />
        {account.status !== 'in' && (
          <Row title="Tu nombre" desc="Para saludarte en Inicio.">
            <input className="text-in" aria-label="Tu nombre para el saludo" value={s.greetingName} placeholder="Opcional" onChange={(e) => updateSettings({ greetingName: e.target.value })} maxLength={24} />
          </Row>
        )}
        <div className="stats-row">
          <div><b>{fmtNum(plays.length)}</b><span>escuchas</span></div>
          <div><b>{fmtNum(favs.length)}</b><span>favoritos</span></div>
          <div><b>{fmtNum(lists.length)}</b><span>listas</span></div>
        </div>
      </section>

      <section className="set-group">
        <h3>Apariencia</h3>
        <Row title="Tema">
          <div className="seg">
            {(
              [
                ['dark', 'Oscuro'],
                ['light', 'Claro'],
                ['system', 'Como el sistema'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} className={(s.theme ?? 'dark') === v ? 'on' : ''} onClick={() => updateSettings({ theme: v })}>
                {l}
              </button>
            ))}
          </div>
        </Row>
        <Row title="Color de la app" desc="Elige uno o pulsa el último para poner el tuyo.">
          <div className="swatches">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                className={`swatch ${s.accent === a.id ? 'on' : ''}`}
                style={{ background: `linear-gradient(135deg, ${a.a}, ${a.b})` }}
                onClick={() => updateSettings({ accent: a.id })}
                aria-label={a.name}
                title={a.name}
              />
            ))}
            <label className={`swatch swatch-custom ${s.accent === 'propio' ? 'on' : ''}`} title="Tu color" style={{ background: s.accent === 'propio' ? s.customAccent : undefined }}>
              <input
                type="color"
                value={s.customAccent || '#a99bff'}
                onChange={(e) => updateSettings({ accent: 'propio', customAccent: e.target.value })}
                aria-label="Elegir tu propio color"
              />
            </label>
          </div>
        </Row>
        <Row title="Colores según la portada" desc="Las cabeceras y la pantalla Reproduciendo toman el color de la canción.">
          <Toggle label="Colores dinámicos" checked={s.dynamicColor} onChange={(v) => updateSettings({ dynamicColor: v })} />
        </Row>
        <Row title="Panel de la derecha" desc="Lo que enseña el panel Reproduciendo en el ordenador.">
          <div className="seg">
            {(
              [
                ['queue', 'A continuación'],
                ['lyrics', 'Letra'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} className={s.panelView === v ? 'on' : ''} onClick={() => updateSettings({ panelView: v })}>
                {l}
              </button>
            ))}
          </div>
        </Row>
        <Row title="Visualizador" desc={isDesktopApp ? 'Reacciona al sonido real de la canción.' : 'Barras que se mueven al ritmo de la canción.'}>
          <div className="seg">
            {(['barras', 'onda', 'off'] as VisualizerKind[]).map((v) => (
              <button key={v} className={s.visualizer === v ? 'on' : ''} onClick={() => updateSettings({ visualizer: v })}>
                {v === 'off' ? 'Ninguno' : v[0].toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
        </Row>
        {s.visualizer !== 'off' && (
          <div className="viz-preview">
            <Visualizer bars={40} height={56} />
          </div>
        )}
        <Row title="Idioma · Language">
          <div className="seg">
            {(
              [
                ['es', 'Español'],
                ['en', 'English'],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                className={currentLang() === v ? 'on' : ''}
                onClick={() => {
                  updateSettings({ lang: v });
                  applyLang();
                }}
              >
                {l}
              </button>
            ))}
          </div>
        </Row>
        {!isMobile && (
          <Row title="Fotogramas por segundo" desc="Lo fluidas que van las animaciones de Onda (visualizador y luces). Más FPS se ve más suave pero gasta más.">
            <div className="seg">
              {(
                [
                  [30, '30'],
                  [60, '60'],
                  [120, '120'],
                  [0, 'Máx.'],
                ] as const
              ).map(([v, l]) => (
                <button key={v} className={(s.fps ?? 30) === v ? 'on' : ''} onClick={() => updateSettings({ fps: v })}>
                  {l}
                </button>
              ))}
            </div>
          </Row>
        )}
        <Row title="Modo compacto" desc="Listas más apretadas, cabe más en pantalla.">
          <Toggle label="Modo compacto" checked={s.compact} onChange={(v) => updateSettings({ compact: v })} />
        </Row>
        <Row title="Reducir animaciones">
          <Toggle label="Reducir animaciones" checked={s.reduceMotion} onChange={(v) => updateSettings({ reduceMotion: v })} />
        </Row>
      </section>

      <section className="set-group">
        <h3>Reproducción</h3>
        <Row title="Reproducción automática" desc="Al acabar la cola, sigue con canciones parecidas.">
          <Toggle label="Reproducción automática" checked={s.autoplay} onChange={(v) => updateSettings({ autoplay: v })} />
        </Row>
        <Row title="Seguir por donde ibas" desc="En canciones de más de 20 minutos (podcasts, sesiones de DJ), al volver a ponerlas siguen desde donde las dejaste.">
          <Toggle label="Seguir por donde ibas" checked={s.resumeLong !== false} onChange={(v) => updateSettings({ resumeLong: v })} />
        </Row>
        {isNativeApp && !isDesktopApp && appAtLeast('2.3.0') && (
          <Row title="Volver a sonar al conectar los cascos" desc="Al quitar o apagar los cascos (también los Bluetooth), o al cambiar por dónde sale el sonido, la música se para. Con esto, si los vuelves a conectar en menos de 10 minutos, sigue sonando sola.">
            <Toggle label="Volver a sonar al conectar los cascos" checked={!!s.resumeOnPlug} onChange={(v) => updateSettings({ resumeOnPlug: v })} />
          </Row>
        )}
        {canNotify() && (
          <Row title="Avisos" desc="Te avisa cuando alguien empieza a seguirte, aunque Onda esté en segundo plano.">
            <Toggle
              label="Avisos"
              checked={s.notifications !== false && notifyGranted}
              onChange={async (v) => {
                if (!v) return updateSettings({ notifications: false });
                const ok = await askNotifyPermission();
                setNotifyGranted(ok);
                updateSettings({ notifications: ok });
                if (!ok) flash('El navegador no deja mandar avisos: actívalos en sus permisos.');
              }}
            />
          </Row>
        )}
        {desktop?.setCloseToTray && (
          <Row title="Al cerrar, seguir en la bandeja" desc="Cerrar la ventana no para la música: Onda se queda junto al reloj de Windows. Para cerrarla del todo, clic derecho en su icono → Cerrar Onda. Atajos: Ctrl+Alt+Espacio (pausa), Ctrl+Alt+→ y ← (siguiente y anterior).">
            <Toggle label="Seguir en la bandeja" checked={!!s.closeToTray} onChange={(v) => updateSettings({ closeToTray: v })} />
          </Row>
        )}
        {((isDesktopApp && appAtLeast('2.0.0')) || (isNativeApp && isAndroid && appAtLeast('2.5.0'))) && (
          <Row title="Igualar volumen" desc="Sube las canciones que suenan bajas, baja las que suenan muy altas y cada canción nueva entra poco a poco: nada de sustos al cambiar de canción.">
            <Toggle label="Igualar volumen" checked={s.normalize !== false} onChange={(v) => updateSettings({ normalize: v })} />
          </Row>
        )}
        {canEq && <EqRow bass={s.eqBass ?? 0} treble={s.eqTreble ?? 0} />}
        <Row title="Vídeo de la canción" desc="La portada va siempre delante y el vídeo se ve detrás, de fondo. «En grande»: solo al abrir la canción en grande. «Siempre»: también detrás de la portada del panel Reproduciendo. «Nunca» es lo que menos gasta.">
          <div className="seg">
            {(
              [
                ['nunca', 'Nunca'],
                ['grande', 'En grande'],
                ['siempre', 'Siempre'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} className={(s.videoMode ?? 'nunca') === v ? 'on' : ''} onClick={() => updateSettings({ videoMode: v })}>
                {l}
              </button>
            ))}
          </div>
        </Row>
        {(s.videoMode ?? 'nunca') !== 'nunca' && (
          <Row title="Difuminado del vídeo" desc={`${(s.videoBlur ?? 24) === 0 ? 'Nítido' : `${s.videoBlur ?? 24} de 40`}. Muy difuminado gasta menos: se pide a YouTube la calidad más baja, que ni se nota.`}>
            <input type="range" min={0} max={40} step={2} value={s.videoBlur ?? 24} onChange={(e) => updateSettings({ videoBlur: Number(e.target.value) })} aria-label="Difuminado del vídeo" />
          </Row>
        )}
        <Row title="Ahorro de datos" desc={`Busca menos canciones por adelantado y gasta menos datos.${isMobile ? ' «Automático» lo activa con datos móviles.' : ''}`}>
          <div className="seg">
            {(
              [
                ['auto', 'Automático'],
                ['on', 'Siempre'],
                ['off', 'Nunca'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} className={(s.dataSaver ?? 'auto') === v ? 'on' : ''} onClick={() => updateSettings({ dataSaver: v })}>
                {l}
              </button>
            ))}
          </div>
        </Row>
        <Row title="Controles del sistema" desc="Teclas multimedia del PC y controles de la pantalla de bloqueo.">
          <Toggle label="Controles del sistema" checked={s.lockScreenControls} onChange={(v) => updateSettings({ lockScreenControls: v })} />
        </Row>
        {desktop?.discord && (
          <Row title="Mostrar en Discord" desc="Tu perfil de Discord enseña la canción que suena, con portada y tiempo. Necesita Discord abierto.">
            <Toggle label="Mostrar en Discord" checked={s.discord !== false} onChange={(v) => updateSettings({ discord: v })} />
          </Row>
        )}
        {isMobile && (
          <p className="muted small note">
            En el móvil, YouTube para la música al bloquear la pantalla o cambiar de app. {isIOS && 'En iPhone, instálala en la pantalla de inicio para la mejor experiencia.'}
          </p>
        )}
      </section>

      <section className="set-group">
        <h3>Recomendaciones</h3>
        <Row title="Actualizar Inicio" desc="Recalcula tus mixes y sugerencias ahora mismo.">
          <button
            className="btn btn-outline btn-sm"
            onClick={async () => {
              flash('Actualizando recomendaciones…');
              await buildHome(true).catch(() => null);
              flash('Recomendaciones actualizadas ✔');
            }}
          >
            Actualizar
          </button>
        </Row>
        <p className="muted small note">Se basan en lo que escuchas más de 30 s, tus favoritos y los artistas que sigues. Todo se calcula en tu dispositivo.</p>
      </section>

      {!isMobile && (
        <section className="set-group">
          <h3>Atajos de teclado</h3>
          <div className="kbd-grid">
            <span><kbd>Espacio</kbd> Reproducir / pausa</span>
            <span><kbd>Shift</kbd>+<kbd>→</kbd> Siguiente</span>
            <span><kbd>Shift</kbd>+<kbd>←</kbd> Anterior</span>
            <span><kbd>→</kbd> / <kbd>←</kbd> Avanzar / retroceder 10 s</span>
            <span><kbd>↑</kbd> / <kbd>↓</kbd> Volumen</span>
            <span><kbd>L</kbd> Me gusta</span>
            <span><kbd>/</kbd> o <kbd>Ctrl</kbd>+<kbd>K</kbd> Buscar</span>
            <span><kbd>F</kbd> Pantalla Reproduciendo</span>
          </div>
        </section>
      )}

      <section className="set-group">
        <h3>YouTube</h3>
        {apiKeyFromEnv() ? (
          <Row title="Conexión con YouTube" desc="Configurada en el despliegue.">
            <span className="pill ok">Conectado</span>
          </Row>
        ) : (
          <Row title="API key de YouTube" desc="YouTube Data API v3 (Google Cloud).">
            <input className="text-in" value={s.apiKey} onChange={(e) => updateSettings({ apiKey: e.target.value.trim() })} placeholder="AIza…" spellCheck={false} />
          </Row>
        )}
        <p className="muted small note">Buscar y explorar es gratis. Cada canción nueva que suena por primera vez gasta un poco del cupo diario gratuito (unas 100 canciones nuevas al día); las ya escuchadas no gastan.</p>
      </section>

      <section className="set-group">
        <h3>Tus datos</h3>
        {account.status === 'in' && (
          <Row title="Guardado en tu cuenta" desc="Favoritos, listas, historial, artistas, álbumes y ajustes se guardan en tu cuenta y son iguales en todos tus aparatos.">
            <SyncBadge />
          </Row>
        )}
        {account.status === 'in' && (
          <Row title="Favoritos en tu perfil" desc="Quien vea tu perfil podrá escuchar y guardar tus favoritos. Tus listas salen solo si las haces públicas (en cada lista: Más… → Hacer pública).">
            <Toggle label="Favoritos en tu perfil" checked={!!s.publicFavs} onChange={(v) => updateSettings({ publicFavs: v })} />
          </Row>
        )}
        <Row title="Copia de seguridad" desc="Pasa favoritos, listas y estadísticas a otro dispositivo.">
          <div className="btn-row">
            <button className="btn btn-outline btn-sm" onClick={download}>
              Exportar
            </button>
            <button className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}>
              Importar
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                importData(await f.text());
                flash('Copia importada ✔');
              } catch (err) {
                flash((err as Error).message);
              }
              e.target.value = '';
            }}
          />
        </Row>
        <Row title="Vaciar caché" desc="Borra búsquedas y recomendaciones guardadas.">
          <button className="btn btn-outline btn-sm" onClick={() => (clearCaches(), flash('Caché vaciada ✔'))}>
            Vaciar
          </button>
        </Row>
        <Row title="Borrar historial" desc="Reinicia Tu Onda y las recomendaciones.">
          <button
            className="btn btn-danger btn-sm"
            onClick={() => {
              if (window.confirm('¿Borrar todo el historial de escuchas? No se puede deshacer.')) {
                clearHistory();
                flash('Historial borrado');
              }
            }}
          >
            Borrar
          </button>
        </Row>
      </section>

      <section className="set-group">
        <h3>App</h3>
        <Row title="Instalar Onda" desc={isStandalone() ? 'Ya la estás usando instalada.' : 'Como una app más, sin barra del navegador.'}>
          <InstallButton compact />
        </Row>
        <Row title="Buscar actualizaciones">
          <button
            className="btn btn-outline btn-sm"
            disabled={checking}
            onClick={async () => {
              setChecking(true);
              const res = await checkForUpdate();
              setChecking(false);
              if (res === 'latest') flash(`Tienes la última versión (${__APP_VERSION__}) ✔`);
              else if (res === 'offline') flash('No se ha podido comprobar: revisa la conexión.');
            }}
          >
            {checking ? 'Buscando…' : 'Comprobar'}
          </button>
        </Row>
        <Row title="Versión">
          <span className="pill">{__APP_VERSION__}</span>
        </Row>
        {isNativeApp && isAndroid && (
          <Row title="App de Android" desc={nativeMedia ? 'Música en segundo plano y controles en notificaciones: activos' : 'Sin controles nativos: instala el último .apk'}>
            <span className="pill">{navigator.userAgent.match(/OndaApp\/([\d.]+)/)?.[1] ?? '?'}</span>
          </Row>
        )}
        <p className="muted small note">
          Catálogo e imágenes: Deezer. Reproducción: YouTube. Dispositivo: {isMobile ? (isIOS ? 'iPhone/iPad' : 'móvil') : 'ordenador'}.
        </p>
      </section>
    </div>
  );
}
