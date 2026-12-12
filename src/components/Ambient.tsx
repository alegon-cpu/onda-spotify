import { useEffect, useState } from 'react';
import { dominantColor } from '../lib/color';
import { settingsStore, useStore } from '../lib/store';
import type { Track } from '../lib/types';
import { knownArt } from '../lib/artwork';

/**
 * Luz de fondo de toda la app: la portada de lo que suena, muy difuminada,
 * con dos manchas de su color que se mueven despacio. Sin música, un atardecer tranquilo.
 */
export function Ambient({ track }: { track: Track | null }) {
  const { dynamicColor } = useStore(settingsStore);
  const img = track && dynamicColor ? knownArt(track) : '';
  const [tint, setTint] = useState('');
  useEffect(() => {
    if (!img) return setTint('');
    let alive = true;
    void dominantColor(img, track?.artist).then((c) => alive && setTint(c));
    return () => {
      alive = false;
    };
  }, [img, track?.artist]);

  return (
    <div className="ambient" aria-hidden="true" style={tint ? { ['--amb' as string]: tint } : undefined}>
      {img && <div key={img} className="ambient-img" style={{ backgroundImage: `url(${img})` }} />}
      <div className="ambient-blob a" />
      <div className="ambient-blob b" />
      <div className="ambient-grain" />
    </div>
  );
}
