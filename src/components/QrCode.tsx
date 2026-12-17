// Código QR para pasar un enlace en persona (tu perfil, una sala): se escanea con la cámara del móvil.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { shareLink } from '../lib/deepLink';

/** Dibuja el QR como SVG (la librería se descarga solo al abrirlo). */
function QrSvg({ text }: { text: string }) {
  const [cells, setCells] = useState<boolean[][] | null>(null);
  useEffect(() => {
    let alive = true;
    void import('qrcode-generator').then(({ default: qrcode }) => {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      const out = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
      if (alive) setCells(out);
    });
    return () => {
      alive = false;
    };
  }, [text]);
  if (!cells) return <div className="qr-box qr-loading" aria-hidden />;
  const n = cells.length;
  const m = 2; // margen blanco, para que la cámara lo lea bien
  let d = '';
  cells.forEach((row, r) => row.forEach((on, c) => on && (d += `M${c + m} ${r + m}h1v1h-1z`)));
  return (
    <svg className="qr-box" viewBox={`0 0 ${n + m * 2} ${n + m * 2}`} role="img" aria-label="Código QR" shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

export function QrSheet({ title, hint, url, shareText, onClose }: { title: string; hint: string; url: string; shareText: string; onClose: () => void }) {
  const [msg, setMsg] = useState('');
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet qr-sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        <p className="muted small">{hint}</p>
        <QrSvg text={url} />
        <p className="small qr-url">{url.replace(/^https:\/\//, '')}</p>
        <button
          className="btn btn-primary"
          onClick={async () => {
            const r = await shareLink(shareText, url);
            if (r === 'copied') setMsg('Enlace copiado.');
          }}
        >
          Compartir enlace
        </button>
        {msg && (
          <p className="small ok-text" role="status">
            {msg}
          </p>
        )}
        <button className="btn btn-ghost" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>,
    document.body,
  );
}
