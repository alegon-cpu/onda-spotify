import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * El reproductor de YouTube vive en UN solo contenedor fijo (moverlo en el DOM lo reiniciaría).
 * Cada <VideoSlot> marca un hueco en pantalla; el contenedor se coloca encima del último hueco
 * visible. Si no hay ninguno, flota en una esquina (YouTube exige que el vídeo esté visible).
 */
type Listener = () => void;
const slots: HTMLElement[] = [];
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((l) => l());

export function VideoSlot({ className = '' }: { className?: string }) {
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

  useEffect(() => {
    const update = () => {
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(() => {
        const el = [...slots].reverse().find((s) => s.offsetParent !== null && s.clientHeight > 0);
        if (!el) return setRect(null);
        const r = el.getBoundingClientRect();
        setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
      });
    };
    listeners.add(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    const iv = window.setInterval(update, 800); // por si una animación mueve el hueco
    update();
    return () => {
      listeners.delete(update);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      window.clearInterval(iv);
    };
  }, []);

  const style = rect ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : undefined;
  return (
    <div className={`video-dock ${active ? '' : 'idle'} ${rect ? 'slotted' : 'floating'}`} style={style}>
      <div id={hostId} />
    </div>
  );
}
