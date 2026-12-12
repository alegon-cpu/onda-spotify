import { useEffect, useState, type ReactNode } from 'react';
import { dominantColor } from '../lib/color';
import { settingsStore, useStore } from '../lib/store';

/** Cabecera de página con el color de la portada (como en las apps de música). */
export function Hero({
  image,
  imageNode,
  round,
  kicker,
  title,
  meta,
  seed,
  children,
}: {
  image?: string;
  imageNode?: ReactNode;
  round?: boolean;
  kicker?: string;
  title: string;
  meta?: ReactNode;
  seed?: string;
  children?: ReactNode;
}) {
  const [color, setColor] = useState('var(--panel-2)');
  const { dynamicColor } = useStore(settingsStore);
  useEffect(() => {
    if (!dynamicColor) return setColor('var(--accent-dark)');
    let alive = true;
    void dominantColor(image, seed ?? title).then((c) => alive && setColor(c));
    return () => {
      alive = false;
    };
  }, [image, seed, title, dynamicColor]);

  return (
    <div className="hero-page" style={{ ['--hero' as string]: color }}>
      <div className="hero-inner">
        <div className={`hero-art ${round ? 'round' : ''}`}>{imageNode ?? (image ? <img src={image} alt="" /> : null)}</div>
        <div className="hero-text">
          {kicker && <span className="hero-label">{kicker}</span>}
          <h1 className={title.length > 28 ? 'long' : ''}>{title}</h1>
          {meta && <div className="hero-meta">{meta}</div>}
        </div>
      </div>
      {children && <div className="hero-actions">{children}</div>}
    </div>
  );
}

export function Loading({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div className="loading">
      <span className="spinner" />
      {label}
    </div>
  );
}

export function Skeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="skeleton-shelf">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-card">
          <div />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}
