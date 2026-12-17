import { useEffect, useRef, useState } from 'react';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { usePosition } from '../hooks/usePlayer';
import { getLyrics, type Lyrics } from '../lib/lyrics';
import { needsRomaji, romanize, translate } from '../lib/translate';
import { appHidden } from '../lib/visibility';

const EXTRA_KEY = 'onda.lyricsExtra';
function readExtra(): { romaji: boolean; tr: boolean } {
  try {
    return { romaji: false, tr: false, ...JSON.parse(localStorage.getItem(EXTRA_KEY) || '{}') };
  } catch {
    return { romaji: false, tr: false };
  }
}

/** Letra de la canción que suena. La línea actual se resalta y se mantiene centrada. */
export function LyricsView({ className = '' }: { className?: string }) {
  const { state, controls } = usePlayerCtx();
  const t = state.current;
  const [data, setData] = useState<{ key: string; lyrics: Lyrics | null; error?: boolean } | null>(null);
  const key = t ? `${t.artist}|${t.title}` : '';
  const box = useRef<HTMLDivElement>(null);
  const pos = usePosition();

  useEffect(() => {
    if (!t) return;
    let alive = true;
    getLyrics(t)
      .then((lyrics) => alive && setData({ key, lyrics }))
      .catch(() => alive && setData({ key, lyrics: null, error: true }));
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = data?.key === key ? data : null;
  const lines = ready?.lyrics?.synced ?? null;

  // Romaji y traducción (se recuerdan para las siguientes canciones)
  const [extra, setExtraState] = useState(readExtra);
  const setExtra = (p: Partial<{ romaji: boolean; tr: boolean }>) => {
    const next = { ...extra, ...p };
    setExtraState(next);
    localStorage.setItem(EXTRA_KEY, JSON.stringify(next));
  };
  const texts = lines ? lines.map((l) => l.text) : ready?.lyrics?.plain ? ready.lyrics.plain.split(/\r?\n/) : null;
  const canRomaji = !!texts && needsRomaji(texts.join('\n'));
  const [rm, setRm] = useState<{ key: string; lines: string[] | null } | null>(null);
  const [tr, setTr] = useState<{ key: string; lines: string[] | null } | null>(null);
  const textKey = texts ? `${key}#${texts.length}` : '';
  useEffect(() => {
    if (!texts || !extra.romaji || !canRomaji || rm?.key === textKey) return;
    let alive = true;
    void romanize(texts).then((r) => alive && setRm({ key: textKey, lines: r }));
    return () => void (alive = false);
  }, [textKey, extra.romaji]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!texts || !extra.tr || tr?.key === textKey) return;
    let alive = true;
    void translate(texts).then((r) => alive && setTr({ key: textKey, lines: r }));
    return () => void (alive = false);
  }, [textKey, extra.tr]); // eslint-disable-line react-hooks/exhaustive-deps
  const rmLines = extra.romaji && canRomaji && rm?.key === textKey ? rm.lines : null;
  const trLines = extra.tr && tr?.key === textKey ? tr.lines : null;
  const waiting = (extra.romaji && canRomaji && rm?.key !== textKey) || (extra.tr && tr?.key !== textKey);
  const failed = (extra.romaji && canRomaji && rm?.key === textKey && !rm.lines) || (extra.tr && tr?.key === textKey && !tr.lines);
  // Un poco por delante para que la línea se ilumine justo cuando se canta
  let cur = -1;
  if (lines) for (let i = 0; i < lines.length && lines[i].ms <= pos + 300; i++) cur = i;

  // Si tocas o deslizas la letra para leerla, deja de seguir la canción un rato (antes te la
  // movía mientras leías); vuelve a seguirla sola a los 5 s o al pulsar «Volver a la canción».
  const [userAt, setUserAt] = useState(0);
  const following = Date.now() - userAt > 5000;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const mark = () => setUserAt(Date.now());
    el.addEventListener('touchstart', mark, { passive: true });
    el.addEventListener('touchmove', mark, { passive: true });
    el.addEventListener('wheel', mark, { passive: true });
    return () => {
      el.removeEventListener('touchstart', mark);
      el.removeEventListener('touchmove', mark);
      el.removeEventListener('wheel', mark);
    };
  }, []);
  useEffect(() => {
    if (!userAt) return;
    const id = window.setTimeout(() => setUserAt(0), 5100);
    return () => window.clearTimeout(id);
  }, [userAt]);

  useEffect(() => {
    const el = box.current;
    if (!el || cur < 0 || !following || appHidden() || !el.clientHeight) return;
    const line = el.querySelector<HTMLElement>(`[data-i="${cur}"]`);
    if (!line) return;
    // posición de la línea dentro de la letra (no respecto a otra parte de la pantalla)
    const top = el.scrollTop + line.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 2 + line.clientHeight / 2;
    const far = Math.abs(top - el.scrollTop) > el.clientHeight;
    el.scrollTo({ top: Math.max(0, top), behavior: far ? 'auto' : 'smooth' });
  }, [cur, following]);

  if (!t) return null;
  let body;
  if (!ready) body = <p className="lyrics-note">Buscando la letra…</p>;
  else if (ready.error) body = <p className="lyrics-note">No se ha podido cargar la letra. Comprueba la conexión.</p>;
  else if (ready.lyrics?.instrumental) body = <p className="lyrics-note">Esta canción es instrumental.</p>;
  else if (lines)
    body = lines.map((l, i) => (
      <button key={i} data-i={i} className={`lyric ${i === cur ? 'now' : i < cur ? 'past' : ''}`} onClick={() => controls.seek(l.ms)}>
        {(rmLines?.[i] ?? l.text) || '♪'}
        {trLines?.[i] && <span className="lyric-tr">{trLines[i]}</span>}
      </button>
    ));
  else if (ready.lyrics?.plain)
    body = (
      <>
        <p className="lyrics-note">Esta letra no va sincronizada con la canción.</p>
        {rmLines || trLines ? (
          <div className="lyrics-plain">
            {texts!.map((l, i) => (
              <p key={i} className="plain-line">
                {rmLines?.[i] ?? l}
                {trLines?.[i] && <span className="lyric-tr">{trLines[i]}</span>}
              </p>
            ))}
          </div>
        ) : (
          <p className="lyrics-plain">{ready.lyrics.plain}</p>
        )}
      </>
    );
  else body = <p className="lyrics-note">No hay letra para esta canción.</p>;

  return (
    <div className={`lyrics-box ${className}`}>
      {texts && (
        <div className="lyrics-tools">
          {canRomaji && (
            <button className={`chip sm ${extra.romaji ? 'on' : ''}`} onClick={() => setExtra({ romaji: !extra.romaji })} aria-pressed={extra.romaji}>
              Aa Romaji
            </button>
          )}
          <button className={`chip sm ${extra.tr ? 'on' : ''}`} onClick={() => setExtra({ tr: !extra.tr })} aria-pressed={extra.tr}>
            🌐 Traducir
          </button>
          {waiting && <span className="muted small">Preparando…</span>}
          {failed && <span className="muted small">No se ha podido. Comprueba la conexión.</span>}
        </div>
      )}
      {lines && !following && (
        <button className="chip sm lyrics-back" onClick={() => setUserAt(0)}>
          Volver a la canción
        </button>
      )}
      <div className="lyrics" ref={box} aria-live="off">
      {body}
      <p className="lyrics-credit">Letras de LRCLIB</p>
      </div>
    </div>
  );
}
