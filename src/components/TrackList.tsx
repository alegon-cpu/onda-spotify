import type { Track } from '../lib/api';
import { artists, cover, fmtTime } from '../lib/format';

interface Props {
  tracks: Track[];
  currentUri?: string;
  onPlay: (t: Track, index: number) => void;
}

export function TrackList({ tracks, currentUri, onPlay }: Props) {
  return (
    <ul className="tracks">
      {tracks.map((t, i) => (
        <li key={`${t.id}-${i}`}>
          <button className={`track ${t.uri === currentUri ? 'active' : ''}`} onClick={() => onPlay(t, i)}>
            <img src={cover(t.album.images, true)} alt="" loading="lazy" width={44} height={44} />
            <span className="track-text">
              <span className="track-name">{t.name}</span>
              <span className="track-artist">{artists(t.artists)}</span>
            </span>
            <span className="track-time">{fmtTime(t.duration_ms)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
