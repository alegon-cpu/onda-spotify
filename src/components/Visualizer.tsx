import { useEffect, useRef } from 'react';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { settingsStore, useStore } from '../lib/store';
import { position } from '../hooks/usePlayer';
import { appAway, appHidden, onVisibility } from '../lib/visibility';
import { isMobile } from '../lib/device';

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

/*
 * App de PC: el reproductor solo mide el sonido mientras alguna gráfica se está dibujando.
 * Con todas paradas (ocultas, tapadas, en pausa o la ventana minimizada) se le dice que pare.
 */
const drawing = new Set<object>();
let spectrumWanted: boolean | null = null;
function tellSpectrum(force = false) {
  const want = drawing.size > 0;
  if (!force && want === spectrumWanted) return;
  spectrumWanted = want;
  const f = document.getElementById('yt-host') as HTMLIFrameElement | null;
  f?.contentWindow?.postMessage({ onda: 'spectrum', want }, '*');
}
if (typeof window !== 'undefined') {
  // el reproductor avisa al empezar a medir (p. ej. tras cargarse): se le repite lo que toca
  window.addEventListener('message', (e) => {
    if ((e.data as { onda?: string } | null)?.onda === 'spectrum-ready') tellSpectrum(true);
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
  // La música de hoy suena casi siempre «a tope»: se quita el suelo (lo que siempre está) y se da
  // contraste, para que las barras se muevan por la mitad y solo los golpes lleguen arriba.
  // Los agudos llegan más flojos: se compensan un poco.
  const x = Math.max(0, (v * (1 + (i / n) * 0.3) - 0.4) / 0.6);
  return Math.pow(x, 1.7);
}

/** "#a78bfa" / "rgb(1 2 3)" → tono (0..360). */
function hueOf(color: string, fallback: number) {
  let r = 0, gr = 0, b = 0;
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  const rgb = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i.exec(color);
  if (hex) {
    const n = parseInt(hex[1], 16);
    [r, gr, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  } else if (rgb) [r, gr, b] = [+rgb[1], +rgb[2], +rgb[3]];
  else return fallback;
  const max = Math.max(r, gr, b), min = Math.min(r, gr, b);
  if (max === min) return fallback;
  const d = max - min;
  const h = max === r ? ((gr - b) / d) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4;
  return (h * 60 + 360) % 360;
}

/**
 * Visualizador animado. El audio sale del reproductor de YouTube (otro dominio), así que el
 * navegador no deja leer las frecuencias reales: el movimiento se sincroniza con el tempo (BPM)
 * de la canción y con su posición, imitando un analizador de espectro.
 */
/** Gráficas grandes abiertas: mientras hay una, las pequeñas (tapadas por ella) no se dibujan. */
let heroes = 0;
const heroListeners = new Set<() => void>();
const setHeroes = (d: number) => {
  heroes += d;
  heroListeners.forEach((l) => l());
};

export function Visualizer({ bars = 48, height = 64, className = '', hero }: { bars?: number; height?: number; className?: string; hero?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { state } = usePlayerCtx();
  const settings = useStore(settingsStore);
  const live = useRef({ playing: state.isPlaying, bpm: state.bpm, pos: 0, at: performance.now(), seed: state.current?.title ?? '' });
  live.current.playing = state.isPlaying;
  live.current.bpm = state.bpm;
  live.current.seed = state.current?.title ?? '';
  const wake = useRef<() => void>(() => {});
  useEffect(() => wake.current(), [state.isPlaying]);

  useEffect(() => {
    const c = ref.current;
    if (!c || settings.visualizer === 'off') return;
    const g = c.getContext('2d')!;
    let raf = 0;
    const levels = new Float32Array(bars);
    const peaks = new Float32Array(bars);
    const smooth = new Float32Array(bars);
    // Modo grande: colores que fluyen con la música y la pantalla que late con los graves
    const host = hero ? (c.closest('.np-screen') as HTMLElement | null) : null;
    let drift = 0;
    let bass = 0;
    let lastT = performance.now();
    let hues = [265, 190, 320];
    let huesAt = 0;
    let varsAt = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      c.width = c.clientWidth * dpr;
      c.height = c.clientHeight * dpr;
      queueMicrotask(() => wake.current()); // vuelve a dibujar si estaba parada por no verse
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    const accent = getComputedStyle(document.documentElement);
    // Ahorro: la gráfica grande va a 30 fps (se ve igual de fluida y gasta la mitad que a 60) y las
    // pequeñas a 20. Si no suena nada, la app no se ve o la gráfica está oculta, se para del todo.
    // En el PC se puede elegir en Ajustes (30, 60, 120 o los de la pantalla); las pequeñas, a la mitad
    const fpsNow = () => {
      const f = isMobile ? 30 : (settingsStore.get().fps ?? 30);
      const ms = f ? 1000 / f : 0;
      return hero ? ms : Math.max(ms * 2, 33);
    };
    let frameMs = fpsNow();
    const offFps = settingsStore.subscribe(() => (frameMs = fpsNow()));
    let onScreen = true;
    const io = new IntersectionObserver((e) => {
      onScreen = e[e.length - 1].isIntersecting;
      if (onScreen) start();
    });
    io.observe(c);
    if (hero) setHeroes(1);
    const onHeroes = () => start();
    if (!hero) heroListeners.add(onHeroes);
    const covered = () => !hero && heroes > 0;
    let lastFrame = 0;
    let env = 0.6;
    let running = false;
    const me = {};
    const setRun = (on: boolean) => {
      running = on;
      if (on) drawing.add(me);
      else drawing.delete(me);
      tellSpectrum();
    };
    const syncPos = () => {
      const p = position.get();
      if (p !== live.current.pos) {
        live.current.pos = p;
        live.current.at = performance.now();
      }
    };
    const unsubPos = position.subscribe(syncPos);
    syncPos();
    const start = () => {
      if (running || appHidden() || !onScreen || !c.clientWidth || covered()) return;
      setRun(true);
      raf = requestAnimationFrame(draw);
    };
    wake.current = start;
    const offVis = onVisibility(() => (appHidden() ? (cancelAnimationFrame(raf), (setRun(false))) : start()));

    const draw = (now: number) => {
      // con otra ventana delante (PC), a 10 fps: se sigue moviendo pero gasta mucho menos
      if (now - lastFrame < (appAway() ? 100 : frameMs - 2)) {
        raf = requestAnimationFrame(draw);
        return;
      }
      lastFrame = now;
      const L = live.current;
      const W = c.width;
      const H = c.height;
      if (!W || !H || !onScreen || covered()) {
        setRun(false); // oculta: se para hasta que vuelva a verse
        return;
      }
      g.clearRect(0, 0, W, H);
      const dtN = Math.min(4, (now - lastT) / 16.7); // 1 = un fotograma a 60 fps
      lastT = now;
      const tSec = (L.pos + (L.playing ? now - L.at : 0)) / 1000;
      const beat = 60 / (L.bpm || 110);
      const phase = (tSec % beat) / beat;
      const kick = Math.exp(-phase * 5); // golpe en cada pulso
      const half = Math.exp(-(((tSec + beat / 2) % beat) / beat) * 7) * 0.5; // contratiempo
      let seed = 0;
      for (const ch of L.seed) seed = (seed * 33 + ch.charCodeAt(0)) % 1000;
      // Ganancia automática: lo más alto de los últimos segundos se lleva al 70 % de la altura;
      // así queda sitio para que los golpes suban más y las barras no se queden pegadas al techo.
      const realNow = L.playing && now - spectrum.at < 300;
      if (realNow) {
        let fm = 0;
        for (let i = 0; i < bars; i++) fm = Math.max(fm, realLevel(i, bars));
        env = Math.max(fm, env * Math.pow(0.996, dtN), 0.25);
      }
      const gain = 0.7 / env;

      for (let i = 0; i < bars; i++) {
        const f = i / bars; // 0 graves → 1 agudos
        const n1 = Math.sin(tSec * (1.7 + f * 6) + i * 1.3 + seed) * 0.5 + 0.5;
        const n2 = Math.sin(tSec * (3.1 + f * 9) + i * 0.7 + seed * 0.3) * 0.5 + 0.5;
        const body = 0.25 + 0.75 * Math.pow(1 - f, 1.3); // más energía en graves
        const real = L.playing && now - spectrum.at < 300;
        let target = real
          ? 0.02 + realLevel(i, bars) * gain
          : L.playing
          ? (body * (0.45 * n1 * n1 + 0.3 * n2) + kick * (1 - f) * 0.6 + half * f * 0.55) * 0.72 + 0.03
          : 0.03;
        // techo suave: cuanto más arriba, más cuesta subir
        target = target > 0.7 ? 0.7 + (1 - Math.exp(-(target - 0.7) * 2.2)) * 0.28 : target;
        // subida rápida, caída suave (como un analizador real)
        // subida rápida, caída suave (como un analizador real), igual a cualquier velocidad de pantalla
        const k = target > levels[i] ? (real ? 0.7 : 0.5) : real ? 0.18 : 0.12;
        levels[i] += (target - levels[i]) * (1 - Math.pow(1 - k, dtN));
      }

      if (hero) {
        // Suavizado entre barras vecinas: el conjunto se mueve como una ola, sin dientes de sierra
        for (let i = 0; i < bars; i++) smooth[i] = (levels[Math.max(0, i - 1)] + levels[i] * 2 + levels[Math.min(bars - 1, i + 1)]) / 4;
        let low = 0;
        const nLow = Math.max(2, Math.floor(bars / 8));
        for (let i = 0; i < nLow; i++) low += smooth[i];
        low /= nLow;
        bass += (low - bass) * (1 - Math.pow(low > bass ? 0.4 : 0.88, dtN));
        drift = (drift + dtN * (0.25 + bass * 2.4)) % 360;
        if (host && now - varsAt > 50) {
          varsAt = now;
          host.style.setProperty('--beat', bass.toFixed(3));
          host.style.setProperty('--hue', drift.toFixed(1));
        }
        if (now - huesAt > 1000) {
          huesAt = now;
          const cs = getComputedStyle(host ?? c);
          hues = [hueOf(cs.getPropertyValue('--accent'), 265), hueOf(cs.getPropertyValue('--accent-2'), 190), hueOf(cs.getPropertyValue('--np'), 320)];
        }
      }

      if (hero && settings.visualizer !== 'onda') {
        drawHero();
        return next();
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
      next();

      function drawHero() {
        // Barras grandes en espejo desde el centro (hacia arriba y hacia abajo), cada una con su color,
        // que va recorriendo la gráfica; con los graves todo brilla y crece un poco más.
        const mid = H * 0.5;
        const reach = H * 0.49;
        const gap = Math.max(1.5 * dpr, (W / bars) * 0.26);
        const bw = Math.max(1, W / bars - gap);
        const r = Math.min(bw / 2, 6 * dpr);
        for (let i = 0; i < bars; i++) {
          // más vivo: las barras suben antes y llegan más lejos
          const v = Math.min(0.98, smooth[i] * (0.95 + bass * 0.08));
          const up = Math.max(2 * dpr, v * reach);
          const down = up * 0.82;
          const x = i * (bw + gap) + gap / 2;
          const f = i / (bars - 1);
          // mezcla de los tres tonos a lo largo de la gráfica, desplazada por la música
          const pos = (f * 2 + drift / 60) % 3;
          const a = hues[Math.floor(pos) % 3];
          const b = hues[(Math.floor(pos) + 1) % 3];
          let d = b - a;
          if (d > 180) d -= 360;
          if (d < -180) d += 360;
          const hue = (a + d * (pos % 1) + 360) % 360;
          const light = 56 + v * 22;
          const col = `hsl(${hue.toFixed(0)} 95% ${light.toFixed(0)}%)`;
          g.fillStyle = col;
          g.beginPath();
          g.roundRect(x, mid - up, bw, up, [r, r, 0, 0]);
          g.fill();
          // mitad de abajo, algo más suave
          g.globalAlpha = 0.5;
          g.beginPath();
          g.roundRect(x, mid + 1.5 * dpr, bw, down, [0, 0, r, r]);
          g.fill();
          g.globalAlpha = 1;
          // marcas de pico que caen despacio, arriba y abajo
          peaks[i] = Math.max(v, peaks[i] - 0.007 * dtN);
          if (peaks[i] > 0.06) {
            const py = peaks[i] * reach;
            g.fillStyle = `hsl(${hue.toFixed(0)} 100% 90%)`;
            g.fillRect(x, mid - py - 5 * dpr, bw, 2.5 * dpr);
            g.globalAlpha = 0.45;
            g.fillRect(x, mid + py * 0.82 + 3 * dpr, bw, 2 * dpr);
            g.globalAlpha = 1;
          }
        }
      }

      function next() {
        // En pausa, cuando las barras ya han bajado, se deja de dibujar hasta que vuelva a sonar.
        let settled = !L.playing;
        if (settled) for (let i = 0; i < bars; i++) if (levels[i] > 0.035 || peaks[i] > 0.07) settled = false;
        if (settled) {
          setRun(false);
          host?.style.setProperty('--beat', '0');
          return;
        }
        raf = requestAnimationFrame(draw);
      }
    };
    start();
    return () => {
      cancelAnimationFrame(raf);
      setRun(false);
      wake.current = () => {};
      unsubPos();
      offVis();
      ro.disconnect();
      offFps();
      io.disconnect();
      heroListeners.delete(onHeroes);
      if (hero) setHeroes(-1);
    };
  }, [bars, settings.visualizer, hero]);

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
