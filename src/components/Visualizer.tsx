import { useEffect, useRef } from 'react';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { settingsStore, useStore } from '../lib/store';

/**
 * Espectro real: en la app de PC, el reproductor de YouTube mide las frecuencias del vídeo
 * (desktop/yt-spectrum.js) y las manda aquí. Si no llegan, se usa la animación por ritmo.
 */
const spectrum = { bands: [] as number[], at: 0 };
if (typeof window !== 'undefined') {
  window.addEventListener('message', (e) => {
    const d = e.data as { onda?: string; bands?: number[] } | null;
    if (!d || d.onda !== 'spectrum' || !Array.isArray(d.bands)) return;
    if (!/^https:\/\/(www\.)?(youtube\.com|youtube-nocookie\.com)$/.test(e.origin)) return;
    spectrum.bands = d.bands;
    spectrum.at = performance.now();
  });
}

/** Nivel 0..1 de la barra i (de n) a partir de las bandas reales. */
function realLevel(i: number, n: number) {
  const b = spectrum.bands;
  const a = Math.floor((i / n) * b.length);
  const z = Math.max(a + 1, Math.floor(((i + 1) / n) * b.length));
  let sum = 0;
  for (let k = a; k < z; k++) sum += b[k];
  const v = sum / (z - a) / 255;
  // los agudos llegan más flojos: se compensan un poco, y se da contraste
  return Math.min(1, Math.pow(v * (1 + (i / n) * 0.35), 1.6) * 1.15);
}

/**
 * Visualizador animado. El audio sale del reproductor de YouTube (otro dominio), así que el
 * navegador no deja leer las frecuencias reales: el movimiento se sincroniza con el tempo (BPM)
 * de la canción y con su posición, imitando un analizador de espectro.
 */
export function Visualizer({ bars = 48, height = 64, className = '' }: { bars?: number; height?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { state } = usePlayerCtx();
  const settings = useStore(settingsStore);
  const live = useRef({ playing: state.isPlaying, bpm: state.bpm, pos: state.positionMs, at: performance.now(), seed: state.current?.title ?? '' });
  live.current = { playing: state.isPlaying, bpm: state.bpm, pos: state.positionMs, at: live.current.pos === state.positionMs ? live.current.at : performance.now(), seed: state.current?.title ?? '' };

  useEffect(() => {
    const c = ref.current;
    if (!c || settings.visualizer === 'off') return;
    const g = c.getContext('2d')!;
    let raf = 0;
    const levels = new Float32Array(bars);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      c.width = c.clientWidth * dpr;
      c.height = c.clientHeight * dpr;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    const accent = getComputedStyle(document.documentElement);

    const draw = (now: number) => {
      const L = live.current;
      const W = c.width;
      const H = c.height;
      if (!W || !H) {
        raf = requestAnimationFrame(draw);
        return;
      }
      g.clearRect(0, 0, W, H);
      const tSec = (L.pos + (L.playing ? now - L.at : 0)) / 1000;
      const beat = 60 / (L.bpm || 110);
      const phase = (tSec % beat) / beat;
      const kick = Math.exp(-phase * 5); // golpe en cada pulso
      const half = Math.exp(-(((tSec + beat / 2) % beat) / beat) * 7) * 0.5; // contratiempo
      let seed = 0;
      for (const ch of L.seed) seed = (seed * 33 + ch.charCodeAt(0)) % 1000;

      for (let i = 0; i < bars; i++) {
        const f = i / bars; // 0 graves → 1 agudos
        const n1 = Math.sin(tSec * (1.7 + f * 6) + i * 1.3 + seed) * 0.5 + 0.5;
        const n2 = Math.sin(tSec * (3.1 + f * 9) + i * 0.7 + seed * 0.3) * 0.5 + 0.5;
        const body = 0.25 + 0.75 * Math.pow(1 - f, 1.3); // más energía en graves
        const real = L.playing && now - spectrum.at < 300;
        let target = real
          ? 0.02 + realLevel(i, bars)
          : L.playing
          ? body * (0.35 * n1 + 0.25 * n2) + kick * (1 - f) * 0.55 + half * f * 0.6 + 0.04
          : 0.03;
        target = Math.min(1, target);
        // subida rápida, caída suave (como un analizador real)
        levels[i] = target > levels[i]
          ? levels[i] + (target - levels[i]) * (real ? 0.7 : 0.5)
          : levels[i] + (target - levels[i]) * (real ? 0.18 : 0.12);
      }

      const a1 = accent.getPropertyValue('--accent').trim() || '#8b5cf6';
      const a2 = accent.getPropertyValue('--accent-2').trim() || '#22d3ee';
      const grad = g.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, a1);
      grad.addColorStop(1, a2);
      g.fillStyle = grad;
      g.strokeStyle = grad;

      if (settings.visualizer === 'onda') {
        g.lineWidth = 3 * dpr;
        g.beginPath();
        for (let i = 0; i < bars; i++) {
          const x = (i / (bars - 1)) * W;
          const y = H / 2 + Math.sin(i * 0.6 + tSec * 6) * levels[i] * H * 0.45;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke();
      } else {
        const gap = Math.max(1, W / bars * 0.28);
        const bw = Math.max(1, W / bars - gap);
        for (let i = 0; i < bars; i++) {
          const h = Math.max(2 * dpr, levels[i] * H);
          const x = i * (bw + gap) + gap / 2;
          const r = Math.max(0, Math.min(bw / 2, 4 * dpr));
          g.beginPath();
          g.roundRect(x, H - h, bw, h, [r, r, 0, 0]);
          g.fill();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [bars, settings.visualizer]);

  if (settings.visualizer === 'off') return null;
  return <canvas ref={ref} className={`visualizer ${className}`} style={{ height }} aria-hidden="true" />;
}

/** Tres barritas animadas (indicador de "sonando" en listas). */
export function Eq({ playing }: { playing: boolean }) {
  return (
    <span className={`eq ${playing ? 'on' : ''}`} aria-label={playing ? 'Sonando' : 'En pausa'}>
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
