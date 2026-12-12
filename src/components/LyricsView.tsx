import { useEffect, useRef, useState } from 'react';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { usePosition } from '../hooks/usePlayer';
import { getLyrics, type Lyrics } from '../lib/lyrics';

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
  // Un poco por delante para que la línea se ilumine justo cuando se canta
  let cur = -1;
  if (lines) for (let i = 0; i < lines.length && lines[i].ms <= pos + 300; i++) cur = i;

  useEffect(() => {
    const el = box.current;
    if (!el || cur < 0) return;
    const line = el.querySelector<HTMLElement>(`[data-i="${cur}"]`);
    if (!line) return;
    const top = line.offsetTop - el.clientHeight / 2 + line.clientHeight / 2;
    el.scrollTo({ top, behavior: 'smooth' });
  }, [cur]);

  if (!t) return null;
  let body;
  if (!ready) body = <p className="lyrics-note">Buscando la letra…</p>;
  else if (ready.error) body = <p className="lyrics-note">No se ha podido cargar la letra. Comprueba la conexión.</p>;
  else if (ready.lyrics?.instrumental) body = <p className="lyrics-note">Esta canción es instrumental.</p>;
  else if (lines)
    body = lines.map((l, i) => (
      <button key={i} data-i={i} className={`lyric ${i === cur ? 'now' : i < cur ? 'past' : ''}`} onClick={() => controls.seek(l.ms)}>
        {l.text || '♪'}
      </button>
    ));
  else if (ready.lyrics?.plain)
    body = (
      <>
        <p className="lyrics-note">Esta letra no va sincronizada con la canción.</p>
        <p className="lyrics-plain">{ready.lyrics.plain}</p>
      </>
    );
  else body = <p className="lyrics-note">No hay letra para esta canción.</p>;

  return (
    <div className={`lyrics ${className}`} ref={box} aria-live="off">
      {body}
      <p className="lyrics-credit">Letras de LRCLIB</p>
    </div>
  );
}
