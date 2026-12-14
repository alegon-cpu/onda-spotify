import { useEffect, useRef, useState } from 'react';
import { bigArt, findArt, knownArt, sizedArt } from '../lib/artwork';
import { NO_ART, type Track } from '../lib/types';

/**
 * Portada de una canción. Si no tiene, la busca en Deezer cuando aparece en pantalla
 * (no antes, para no hacer cientos de peticiones al abrir una lista larga).
 */
export function Art({ t, className, alt = '', big, eager, px }: { t: Track; className?: string; alt?: string; big?: boolean; eager?: boolean; px?: number }) {
  const known = knownArt(t);
  const [found, setFound] = useState<{ k: string; url: string } | null>(null);
  const ref = useRef<HTMLImageElement>(null);
  const k = `${t.artist}|${t.title}`;
  const src = known !== NO_ART ? known : found?.k === k && found.url ? found.url : NO_ART;

  useEffect(() => {
    if (known !== NO_ART || !t.title) return;
    const el = ref.current;
    let alive = true;
    const go = () => void findArt(t).then((url) => alive && url && setFound({ k, url }));
    if (!el || typeof IntersectionObserver === 'undefined') {
      go();
      return () => void (alive = false);
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          io.disconnect();
          go();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [known, k]); // eslint-disable-line react-hooks/exhaustive-deps

  return <img ref={ref} className={className} src={big ? bigArt(src) : px ? sizedArt(src, px) : src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />;
}
