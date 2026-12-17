import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { createRoom, expectedPos, hostUpdate, joinRoom, leaveRoom, normalizeCode, togetherStore } from '../lib/together';
import { trackKey } from '../lib/types';
import { useAccount } from '../lib/cloud';
import { PENDING_ROOM, roomLink, shareLink } from '../lib/deepLink';
import { QrSheet } from './QrCode';

export const useTogether = () => useSyncExternalStore(togetherStore.subscribe, togetherStore.get);

/**
 * Mantiene la música igual que la de la sala. Va siempre montado (en App):
 *  - anfitrión: avisa al cambiar de canción, pausar, saltar a otro segundo, y cada 10 s
 *  - invitado: pone la canción de la sala y corrige si se separa más de 2 s
 */
export function TogetherSync() {
  const { state, controls } = usePlayerCtx();
  const tg = useTogether();
  const room = tg.room;
  const curKey = state.current ? trackKey(state.current) : '';
  const sent = useRef({ key: '', playing: false, pos: 0, at: 0 });

  // ---- anfitrión ----
  useEffect(() => {
    if (tg.role !== 'host' || !room) return;
    const send = () => {
      const pos = controls.timeMs();
      sent.current = { key: curKey, playing: state.isPlaying, pos, at: Date.now() };
      void hostUpdate(state.current, pos, state.isPlaying);
    };
    if (sent.current.key !== curKey || sent.current.playing !== state.isPlaying) send();
    const iv = window.setInterval(() => {
      const s = sent.current;
      const now = controls.timeMs();
      const expected = s.pos + (s.playing ? Date.now() - s.at : 0);
      // has saltado a otro punto de la canción, o toca el aviso periódico
      if (Math.abs(now - expected) > 2500 || Date.now() - s.at > 10_000) send();
    }, 2000);
    return () => window.clearInterval(iv);
  }, [tg.role, room?.id, curKey, state.isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- invitado ----
  const roomKey = room?.track ? trackKey(room.track) : '';
  useEffect(() => {
    if (tg.role !== 'guest' || !room) return;
    const align = () => {
      const r = togetherStore.get().room;
      if (!r?.track) return;
      const want = expectedPos();
      if (trackKey(r.track) !== curKey) {
        controls.restore([r.track], 0, want, `Escuchando con ${r.hostName}`, r.playing);
        return;
      }
      if (r.playing && !state.isPlaying) controls.play();
      else if (!r.playing && state.isPlaying) controls.pause();
      if (Math.abs(controls.timeMs() - want) > 2000) controls.seek(want);
    };
    align();
    const iv = window.setInterval(align, 5000);
    return () => window.clearInterval(iv);
  }, [tg.role, room?.id, roomKey, room?.playing, room?.pos, curKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}

/** Barra fina arriba mientras estás en una sala. */
export function TogetherBar() {
  const tg = useTogether();
  if (!tg.room) return tg.error ? <div className="together-bar warn">{tg.error}</div> : null;
  const n = Object.keys(tg.room.members ?? {}).length;
  return (
    <div className="together-bar" role="status">
      <span>
        🎧 {tg.role === 'host' ? 'Tu sala' : `Escuchando con ${tg.room.hostName}`} · código <b>{tg.room.id}</b> · {n} {n === 1 ? 'persona' : 'personas'}
      </span>
      <button className="btn btn-ghost btn-sm" onClick={() => void leaveRoom()}>
        Salir
      </button>
    </div>
  );
}

/** Tarjeta de Amigos: crear una sala o unirse con un código. */
export function TogetherCard() {
  const { state, controls } = usePlayerCtx();
  const tg = useTogether();
  const acc = useAccount();
  // si se entró con el enlace de una sala, el código ya viene puesto
  const [code, setCode] = useState(() => sessionStorage.getItem(PENDING_ROOM) ?? '');
  useEffect(() => {
    if (code && sessionStorage.getItem(PENDING_ROOM) === code) setMsg('Te han invitado a esta sala: pulsa Unirme.');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (acc.status !== 'in') return null;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMsg('');
    try {
      await fn();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const [qr, setQr] = useState(false);
  const share = async (id: string) => {
    const r = await shareLink(`Escucha conmigo en Onda: entra con este enlace (código ${id})`, roomLink(id));
    if (r === 'copied') setMsg('Enlace copiado.');
  };

  return (
    <section className="together-card">
      <h2>Escuchar juntos</h2>
      {tg.room ? (
        <>
          <p className="muted">{tg.role === 'host' ? 'Lo que pongas sonará a la vez en los aparatos de quien se una con este código:' : `Estás escuchando lo mismo que ${tg.room.hostName}.`}</p>
          <div className="together-code">{tg.room.id}</div>
          {qr && (
            <QrSheet
              title={`Sala ${tg.room.id}`}
              hint="Que lo escaneen con la cámara del móvil para unirse a la sala."
              url={roomLink(tg.room.id)}
              shareText={`Escucha conmigo en Onda: entra con este enlace (código ${tg.room.id})`}
              onClose={() => setQr(false)}
            />
          )}
          <ul className="together-members">
            {Object.entries(tg.room.members ?? {}).map(([uid, name]) => (
              <li key={uid}>
                {name}
                {uid === tg.room!.host && <span className="muted small"> · anfitrión</span>}
              </li>
            ))}
          </ul>
          <div className="btn-row">
            {tg.role === 'host' && (
              <button className="btn btn-primary btn-sm" onClick={() => void share(tg.room!.id)}>
                Compartir código
              </button>
            )}
            <button className="btn btn-outline btn-sm" onClick={() => setQr(true)}>
              Código QR
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => void leaveRoom()}>
              {tg.role === 'host' ? 'Cerrar la sala' : 'Salir'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">Tú y tus amigos oís la misma canción a la vez, cada uno en su aparato.</p>
          <div className="btn-row">
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void act(() => createRoom(state.current, controls.timeMs(), state.isPlaying))}>
              Crear sala
            </button>
          </div>
          <form
            className="together-join"
            onSubmit={(e) => {
              e.preventDefault();
              sessionStorage.removeItem(PENDING_ROOM);
              void act(() => joinRoom(code));
            }}
          >
            <input value={code} onChange={(e) => setCode(normalizeCode(e.target.value))} placeholder="Código de 6 letras" aria-label="Código de la sala" autoCapitalize="characters" />
            <button className="btn btn-ghost btn-sm" disabled={busy || code.length !== 6}>
              Unirme
            </button>
          </form>
        </>
      )}
      {msg && <p className="muted small">{msg}</p>}
    </section>
  );
}
