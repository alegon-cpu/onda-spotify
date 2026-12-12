import { useEffect, useMemo, useState } from 'react';
import { playsStore, useStore } from '../lib/store';
import { minutes, partOfDay, summarize, type Period, type Summary } from '../lib/stats';
import { fmtNum } from '../lib/format';
import { SparkIcon } from '../components/Icons';

const MIN_PLAYS = 5;

export function WrappedView() {
  const plays = useStore(playsStore);
  const [period, setPeriod] = useState<Period>('year');
  const [story, setStory] = useState(false);
  const sum = useMemo(() => summarize(plays, period), [plays, period]);

  return (
    <section className="wrapped">
      <div className="segmented chips">
        <button className={period === 'year' ? 'on' : ''} onClick={() => setPeriod('year')}>
          Este año
        </button>
        <button className={period === 'month' ? 'on' : ''} onClick={() => setPeriod('month')}>
          Este mes
        </button>
        <button className={period === 'all' ? 'on' : ''} onClick={() => setPeriod('all')}>
          Todo
        </button>
      </div>

      <div className="hero">
        <span className="hero-kicker">
          <SparkIcon size={16} /> Tu Onda · {sum.label}
        </span>
        <span className="hero-num">{fmtNum(minutes(sum.totalMs))}</span>
        <span className="hero-unit">minutos escuchados</span>
        <button className="btn btn-light" disabled={sum.plays < MIN_PLAYS} onClick={() => setStory(true)}>
          Ver mi resumen
        </button>
        {sum.plays < MIN_PLAYS && (
          <span className="small">Escucha al menos {MIN_PLAYS} canciones (30 s cada una) para desbloquearlo.</span>
        )}
      </div>

      <div className="stat-grid">
        <Stat n={sum.plays} label="escuchas" />
        <Stat n={sum.uniqueTracks} label="canciones distintas" />
        <Stat n={sum.uniqueArtists} label="artistas" />
        <Stat n={sum.daysActive} label="días con música" />
      </div>

      {sum.plays > 0 && (
        <>
          <div className="card-box">
            <h4>Top canciones</h4>
            <RankList items={sum.topTracks} metric="count" />
          </div>
          <div className="card-box">
            <h4>Top artistas</h4>
            <RankList items={sum.topArtists} metric="ms" />
          </div>
          <div className="card-box">
            <h4>¿Cuándo escuchas?</h4>
            <HourChart hours={sum.hours} />
            <p className="muted small">Sobre todo {partOfDay(sum.peakHour)} (hacia las {sum.peakHour}:00).</p>
          </div>
        </>
      )}
      <p className="muted small">Las estadísticas se guardan solo en este dispositivo. Puedes copiarlas a otro desde Ajustes.</p>

      {story && <Story sum={sum} onClose={() => setStory(false)} />}
    </section>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="stat">
      <b>{fmtNum(n)}</b>
      <span>{label}</span>
    </div>
  );
}

function RankList({ items, metric }: { items: Summary['topTracks']; metric: 'count' | 'ms' }) {
  return (
    <ol className="rank">
      {items.map((it, i) => (
        <li key={it.key}>
          <span className="rank-n">{i + 1}</span>
          {it.thumb && <img src={it.thumb} alt="" width={48} height={36} loading="lazy" />}
          <span className="track-text">
            <span className="track-name">{it.label}</span>
            {it.sub && <span className="track-artist">{it.sub}</span>}
          </span>
          <span className="track-time">{metric === 'count' ? `${it.count}×` : `${minutes(it.ms)} min`}</span>
        </li>
      ))}
    </ol>
  );
}

function HourChart({ hours }: { hours: number[] }) {
  const max = Math.max(...hours, 1);
  return (
    <div className="hours" aria-hidden="true">
      {hours.map((v, h) => (
        <div key={h} className="hour" title={`${h}:00`}>
          <div style={{ height: `${Math.max(4, (v / max) * 100)}%` }} />
          {h % 6 === 0 && <span>{h}h</span>}
        </div>
      ))}
    </div>
  );
}

// ---------------- Historia a pantalla completa ----------------

const SLIDE_MS = 6500;

function Story({ sum, onClose }: { sum: Summary; onClose: () => void }) {
  const slides = buildSlides(sum);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || i === slides.length - 1) return;
    const id = window.setTimeout(() => setI((x) => x + 1), SLIDE_MS);
    return () => window.clearTimeout(id);
  }, [i, paused, slides.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setI((x) => Math.min(x + 1, slides.length - 1));
      if (e.key === 'ArrowLeft') setI((x) => Math.max(x - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, slides.length]);

  const s = slides[i];
  return (
    <div className={`story bg-${i % 5}`} role="dialog" aria-label="Tu resumen">
      <div className="story-bars">
        {slides.map((_, k) => (
          <div key={k} className="story-bar">
            <div className={k < i ? 'full' : k === i ? (paused ? 'run paused' : 'run') : ''} style={{ animationDuration: `${SLIDE_MS}ms` }} key={`${k}-${i}`} />
          </div>
        ))}
      </div>
      <button className="story-close" onClick={onClose} aria-label="Cerrar">
        ✕
      </button>
      <div
        className="story-body"
        onPointerDown={() => setPaused(true)}
        onPointerUp={(e) => {
          setPaused(false);
          const x = e.clientX / window.innerWidth;
          if (x < 0.3) setI((v) => Math.max(v - 1, 0));
          else setI((v) => Math.min(v + 1, slides.length - 1));
        }}
      >
        <div className="slide" key={i}>
          {s}
        </div>
      </div>
    </div>
  );
}

function buildSlides(sum: Summary) {
  const top = sum.topTracks[0];
  const topA = sum.topArtists[0];
  const mins = minutes(sum.totalMs);
  const day = sum.topDay ? new Date(sum.topDay.date + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }) : '';
  return [
    <>
      <p className="s-kicker">Tu Onda</p>
      <h1 className="s-big">{sum.label}</h1>
      <p className="s-text">Vamos a ver qué ha sonado por aquí.</p>
    </>,
    <>
      <p className="s-kicker">Le has dado al play durante</p>
      <h1 className="s-big">{fmtNum(mins)}</h1>
      <p className="s-text">minutos. {mins >= 60 ? `Eso son ${fmtNum(Math.round(mins / 60))} horas de música.` : '¡Y esto solo acaba de empezar!'}</p>
    </>,
    sum.first && (
      <>
        <p className="s-kicker">Todo empezó con</p>
        <img className="s-cover" src={sum.first.thumb} alt="" />
        <h2 className="s-mid">{sum.first.title}</h2>
        <p className="s-text">{sum.first.artist}</p>
      </>
    ),
    topA && (
      <>
        <p className="s-kicker">Tu artista nº 1</p>
        {topA.thumb && <img className="s-cover round" src={topA.thumb} alt="" />}
        <h1 className="s-big s-fit">{topA.label}</h1>
        <p className="s-text">{fmtNum(minutes(topA.ms))} minutos juntos.</p>
      </>
    ),
    top && (
      <>
        <p className="s-kicker">Tu canción del {sum.period === 'month' ? 'mes' : 'año'}</p>
        <img className="s-cover" src={top.thumb} alt="" />
        <h2 className="s-mid">{top.label}</h2>
        <p className="s-text">
          {top.sub} · la pusiste {top.count} {top.count === 1 ? 'vez' : 'veces'}
        </p>
      </>
    ),
    <>
      <p className="s-kicker">Tu top 5</p>
      <ol className="s-list">
        {sum.topTracks.map((t) => (
          <li key={t.key}>
            <b>{t.label}</b>
            <span>{t.sub}</span>
          </li>
        ))}
      </ol>
    </>,
    <>
      <p className="s-kicker">Tu momento</p>
      <h1 className="s-big">{sum.peakHour}:00</h1>
      <p className="s-text">
        Escuchas sobre todo {partOfDay(sum.peakHour)}.
        {day && ` Tu día más musical fue el ${day}.`}
        {sum.longestStreak > 1 && ` Racha: ${sum.longestStreak} días seguidos.`}
      </p>
    </>,
    <>
      <p className="s-kicker">Tu perfil</p>
      <h1 className="s-big s-fit">{sum.persona.name}</h1>
      <p className="s-text">{sum.persona.text}</p>
    </>,
    <>
      <p className="s-kicker">Tu Onda {sum.label}</p>
      <div className="s-summary">
        <div>
          <span>Top artistas</span>
          <ol>
            {sum.topArtists.map((a) => (
              <li key={a.key}>{a.label}</li>
            ))}
          </ol>
        </div>
        <div>
          <span>Top canciones</span>
          <ol>
            {sum.topTracks.map((t) => (
              <li key={t.key}>{t.label}</li>
            ))}
          </ol>
        </div>
      </div>
      <p className="s-text">
        <b>{fmtNum(mins)}</b> minutos · <b>{sum.persona.name}</b>
      </p>
      <button
        className="btn btn-light"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={() => void shareCard(sum)}
      >
        Compartir imagen
      </button>
    </>,
  ].filter(Boolean);
}

/** Genera una imagen 1080×1920 con el resumen y la comparte (o la descarga). */
async function shareCard(sum: Summary) {
  const W = 1080;
  const H = 1920;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#2a1260');
  grad.addColorStop(0.55, '#5b21b6');
  grad.addColorStop(1, '#0e7490');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  const font = (w: number, s: number) => `${w} ${s}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  const fit = (text: string, max: number) => {
    let t = text;
    while (g.measureText(t).width > max && t.length > 3) t = t.slice(0, -2);
    return t === text ? t : t.trimEnd() + '…';
  };
  g.fillStyle = '#fff';
  g.font = font(700, 54);
  g.fillText(`Tu Onda · ${sum.label}`, 90, 170);
  g.font = font(900, 230);
  g.fillText(fmtNum(minutes(sum.totalMs)), 80, 430);
  g.font = font(500, 52);
  g.fillText('minutos escuchados', 90, 510);

  const col = (title: string, items: string[], y: number) => {
    g.font = font(700, 44);
    g.globalAlpha = 0.75;
    g.fillText(title.toUpperCase(), 90, y);
    g.globalAlpha = 1;
    items.forEach((it, k) => {
      g.font = font(800, 58);
      g.fillText(`${k + 1}`, 90, y + 100 + k * 92);
      g.font = font(600, 56);
      g.fillText(fit(it, W - 260), 170, y + 100 + k * 92);
    });
  };
  col('Top artistas', sum.topArtists.map((a) => a.label), 680);
  col('Top canciones', sum.topTracks.map((t) => t.label), 1230);

  g.font = font(800, 60);
  g.fillText(sum.persona.name, 90, 1800);
  g.font = font(500, 40);
  g.globalAlpha = 0.7;
  g.fillText('Onda', W - 200, 1800);

  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) return;
  const file = new File([blob], `mi-onda-${sum.label}.png`.replace(/\s+/g, '-'), { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Mi Onda' });
      return;
    } catch {
      /* cancelado: se descarga */
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
