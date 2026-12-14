// "Cambiar versión": si suena otra versión de la canción (de fans, doblada, en directo…),
// enseña las mejores que hay en YouTube y deja elegir. La elegida se recuerda para esa canción.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { decode, versionsFor, type Version } from '../lib/youtube';

const mmss = (ms: number | null) => {
  if (!ms || ms < 0) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function VersionsSheet({ onClose }: { onClose: () => void }) {
  const { state, controls } = usePlayerCtx();
  const t = state.current;
  const [list, setList] = useState<Version[] | null>(null);
  const [fail, setFail] = useState(false);

  useEffect(() => {
    if (!t) return;
    let alive = true;
    versionsFor(t)
      .then((v) => {
        if (!alive) return;
        // YouTube no da siempre los mismos resultados: la que suena sale primero aunque no esté
        if (t.id && !v.some((x) => x.id === t.id)) v = [{ id: t.id, title: 'La que suena ahora', channel: '', durationMs: null, score: 0 }, ...v.slice(0, 4)];
        else v = [...v.filter((x) => x.id === t.id), ...v.filter((x) => x.id !== t.id)];
        setList(v);
      })
      .catch(() => alive && setFail(true));
    return () => {
      alive = false;
    };
    // solo al abrir: si cambia la canción, la ventana se cierra
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.dz, t?.title]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  if (!t) return null;
  return createPortal(
    <div className="sheet-backdrop ask-backdrop" onClick={onClose}>
      <div className="sheet ask-text versions" role="dialog" aria-label="Cambiar versión" onClick={(e) => e.stopPropagation()}>
        <h3>Cambiar versión</h3>
        <p className="small muted">
          ¿No suena la canción de verdad? Elige otra de YouTube. La que elijas se queda para «{t.title}».
          {t.durationMs ? ` La original dura ${mmss(t.durationMs)}.` : ''}
        </p>
        {!list && !fail && (
          <p className="muted">
            <span className="spinner" /> Buscando versiones…
          </p>
        )}
        {fail && <p className="muted">No se pudo buscar. Comprueba la conexión.</p>}
        {list?.length === 0 && <p className="muted">No he encontrado otras versiones.</p>}
        {list?.map((v) => {
          const on = v.id === t.id;
          const off = t.durationMs && v.durationMs && v.durationMs > 0 ? Math.abs(v.durationMs - t.durationMs) > 4000 : false;
          return (
            <button
              key={v.id}
              className={`version ${on ? 'on' : ''}`}
              onClick={() => {
                controls.pickVersion(v.id);
                onClose();
              }}
            >
              <img src={`https://i.ytimg.com/vi/${v.id}/default.jpg`} alt="" loading="lazy" />
              <span className="version-text">
                <strong className="ellipsis">{decode(v.title)}</strong>
                <span className="small muted ellipsis">
                  {decode(v.channel)}
                  {v.durationMs && v.durationMs > 0 ? ` · ${mmss(v.durationMs)}` : ''}
                  {off ? ' · otra duración' : ''}
                </span>
              </span>
              {on && <span className="small version-now">Suena</span>}
            </button>
          );
        })}
        <div className="btn-row end">
          <button className="btn btn-ghost" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
