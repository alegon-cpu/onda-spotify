import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { settingsStore, useStore } from '../lib/store';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { Art } from './Art';
import { appHidden } from '../lib/visibility';

/**
 * El reproductor de YouTube vive en UN solo contenedor fijo (moverlo en el DOM lo reiniciaría).
 * Cada <VideoSlot> marca un hueco en pantalla; el contenedor se coloca encima del último hueco
 * visible. Si no hay ninguno, flota en una esquina.
 *
 * Con "Ver el vídeo" apagado (lo normal) los huecos enseñan la portada y el reproductor se queda
 * en un rincón de 2 px: se oye igual y gasta mucha menos batería que pintando el vídeo.
 */
type Listener = () => void;
const slots: HTMLElement[] = [];
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((l) => l());

/** Hueco del vídeo: enseña el vídeo o, si está oculto, la portada de la canción. */
export function VideoSlot({ className = '' }: { className?: string }) {
  const { showVideo } = useStore(settingsStore);
  return showVideo ? <RealSlot className={className} /> : <CoverSlot className={className} />;
}

function CoverSlot({ className }: { className: string }) {
  const { state } = usePlayerCtx();
  const t = state.current;
  if (!t) return null;
  return (
    <div className={`video-slot cover-slot ${className}`}>
      <Art t={t} big alt={`Portada de ${t.title}`} />
    </div>
  );
}

function RealSlot({ className }: { className: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    slots.push(el);
    notify();
    const ro = new ResizeObserver(notify);
    ro.observe(el);
    return () => {
      ro.disconnect();
      slots.splice(slots.indexOf(el), 1);
      notify();
    };
  }, []);
  return <div ref={ref} className={`video-slot ${className}`} />;
}

export function VideoDock({ active, hostId }: { active: boolean; hostId: string }) {
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const raf = useRef(0);
  const { showVideo } = useStore(settingsStore);

  useEffect(() => {
    if (!showVideo) return setRect(null);
    const update = () => {
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(() => {
        const el = [...slots].reverse().find((s) => s.offsetParent !== null && s.clientHeight > 0);
        if (!el) return setRect((o) => (o ? null : o));
        const r = el.getBoundingClientRect();
        // solo si se ha movido: si no, nada que volver a dibujar
        setRect((o) => (o && o.top === r.top && o.left === r.left && o.width === r.width && o.height === r.height ? o : { top: r.top, left: r.left, width: r.width, height: r.height }));
      });
    };
    listeners.add(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    // por si una animación mueve el hueco (en segundo plano, nada: no se ve)
    const iv = window.setInterval(() => !appHidden() && update(), 800);
    update();
    return () => {
      listeners.delete(update);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      window.clearInterval(iv);
    };
  }, [showVideo]);

  const style = rect ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : undefined;
  const where = !showVideo ? 'hidden-video' : rect ? 'slotted' : 'floating';
  return (
    <div className={`video-dock ${active ? '' : 'idle'} ${where}`} style={style} aria-hidden={!showVideo}>
      <div id={hostId} />
    </div>
  );
}
