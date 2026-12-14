import { useEffect, type RefObject } from 'react';

/**
 * Gestos táctiles de la pantalla Reproduciendo:
 *  - deslizar la portada a los lados: canción siguiente / anterior
 *  - deslizar hacia abajo desde la cabecera o la portada: cerrar
 * Mientras arrastras, lo que mueves sigue al dedo (con transform: no hace que React vuelva a pintar).
 */
export function useSwipe(
  screen: RefObject<HTMLElement | null>,
  stage: RefObject<HTMLElement | null>,
  on: { next(): void; prev(): void; close(): void },
) {
  useEffect(() => {
    const scr = screen.current;
    const stg = stage.current;
    if (!scr || !stg) return;
    let x0 = 0;
    let y0 = 0;
    let mode: '' | 'h' | 'v' | 'none' = '';
    let id = -1;

    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || id !== -1) return;
      const el = e.target as HTMLElement;
      // solo desde la portada o la cabecera (no al mover la barra de tiempo o el volumen)
      if (!el.closest('.np-stage, .np-head') || el.closest('button, input, a')) return;
      id = e.pointerId;
      x0 = e.clientX;
      y0 = e.clientY;
      mode = '';
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      if (!mode) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        const fromStage = !!(document.elementFromPoint(x0, y0) as HTMLElement | null)?.closest('.np-stage');
        mode = Math.abs(dx) > Math.abs(dy) ? (fromStage ? 'h' : 'none') : dy > 0 ? 'v' : 'none';
      }
      if (mode === 'h') stg.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`;
      else if (mode === 'v') scr.style.transform = `translateY(${Math.max(0, dy)}px)`;
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      const w = window.innerWidth;
      if (mode === 'h' && Math.abs(dx) > Math.min(90, w * 0.22)) {
        // sale por el lado y entra la siguiente
        stg.style.transition = 'transform .18s ease-in, opacity .18s';
        stg.style.transform = `translateX(${dx > 0 ? w : -w}px)`;
        stg.style.opacity = '0';
        window.setTimeout(() => {
          if (dx < 0) on.next();
          else on.prev();
          stg.style.transition = 'none';
          stg.style.transform = `translateX(${dx > 0 ? -w / 3 : w / 3}px)`;
          requestAnimationFrame(() => {
            stg.style.transition = 'transform .22s ease-out, opacity .22s';
            stg.style.transform = '';
            stg.style.opacity = '';
          });
        }, 180);
        return;
      }
      if (mode === 'v' && dy > Math.min(140, window.innerHeight * 0.18)) {
        scr.style.transition = 'transform .2s ease-in';
        scr.style.transform = `translateY(${window.innerHeight}px)`;
        window.setTimeout(on.close, 190);
        return;
      }
      // no llegó: vuelve a su sitio
      for (const el of [stg, scr]) {
        el.style.transition = 'transform .2s ease-out';
        el.style.transform = '';
      }
      window.setTimeout(() => [stg, scr].forEach((el) => (el.style.transition = '')), 220);
    };

    scr.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      scr.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [screen, stage, on]);
}
