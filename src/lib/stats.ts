import type { Play } from './types';

export type Period = 'year' | 'month' | 'all';

export interface Ranked {
  key: string;
  label: string;
  sub?: string;
  thumb?: string;
  count: number;
  ms: number;
}

export interface Summary {
  period: Period;
  label: string;
  plays: number;
  totalMs: number;
  uniqueTracks: number;
  uniqueArtists: number;
  topTracks: Ranked[];
  topArtists: Ranked[];
  hours: number[]; // ms por hora del día
  peakHour: number;
  daysActive: number;
  longestStreak: number;
  topDay: { date: string; ms: number } | null;
  first: Play | null;
  persona: { name: string; text: string };
}

const dayKey = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function periodLabel(p: Period, now = new Date()) {
  if (p === 'year') return String(now.getFullYear());
  if (p === 'month') return now.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return 'Desde el principio';
}

export function filterPlays(plays: Play[], p: Period, now = new Date()) {
  if (p === 'all') return plays;
  const start = p === 'year' ? new Date(now.getFullYear(), 0, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  return plays.filter((x) => x.ts >= start.getTime());
}

function rank(map: Map<string, Ranked>, by: 'count' | 'ms') {
  return [...map.values()].sort((a, b) => (by === 'count' ? b.count - a.count || b.ms - a.ms : b.ms - a.ms || b.count - a.count));
}

export function summarize(all: Play[], period: Period): Summary {
  const plays = filterPlays(all, period).slice().sort((a, b) => a.ts - b.ts);
  const tracks = new Map<string, Ranked>();
  const artists = new Map<string, Ranked>();
  const days = new Map<string, number>();
  const hours = Array<number>(24).fill(0);
  let totalMs = 0;

  for (const p of plays) {
    totalMs += p.ms;
    const t = tracks.get(p.id) ?? { key: p.id, label: p.title, sub: p.artist, thumb: p.thumb, count: 0, ms: 0 };
    t.count++;
    t.ms += p.ms;
    tracks.set(p.id, t);
    const ak = p.artist.toLowerCase();
    const a = artists.get(ak) ?? { key: ak, label: p.artist, thumb: p.thumb, count: 0, ms: 0 };
    a.count++;
    a.ms += p.ms;
    artists.set(ak, a);
    const dk = dayKey(p.ts);
    days.set(dk, (days.get(dk) ?? 0) + p.ms);
    hours[new Date(p.ts).getHours()] += p.ms;
  }

  // Racha más larga de días seguidos
  const sortedDays = [...days.keys()].sort();
  let longest = 0;
  let run = 0;
  let prev: number | null = null;
  for (const d of sortedDays) {
    const t = new Date(d + 'T12:00:00').getTime();
    run = prev !== null && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = t;
  }

  const topDayEntry = [...days.entries()].sort((a, b) => b[1] - a[1])[0];
  const peakHour = hours.indexOf(Math.max(...hours));
  const topTracks = rank(tracks, 'count');
  const topArtists = rank(artists, 'ms');

  return {
    period,
    label: periodLabel(period),
    plays: plays.length,
    totalMs,
    uniqueTracks: tracks.size,
    uniqueArtists: artists.size,
    topTracks: topTracks.slice(0, 5),
    topArtists: topArtists.slice(0, 5),
    hours,
    peakHour,
    daysActive: days.size,
    longestStreak: longest,
    topDay: topDayEntry ? { date: topDayEntry[0], ms: topDayEntry[1] } : null,
    first: plays[0] ?? null,
    persona: persona(plays.length, tracks.size, topTracks[0], peakHour),
  };
}

function persona(plays: number, unique: number, top: Ranked | undefined, peak: number) {
  const variety = plays ? unique / plays : 0;
  if (top && plays >= 10 && top.count / plays >= 0.2)
    return { name: 'El Fiel', text: `Cuando una canción te engancha, no la sueltas. "${top.label}" lo sabe bien.` };
  if (peak >= 0 && peak < 5) return { name: 'Criatura Nocturna', text: 'Tu música suena mejor cuando todos duermen.' };
  if (variety >= 0.75) return { name: 'El Explorador', text: 'Casi nunca repites: siempre buscando lo siguiente.' };
  if (peak >= 6 && peak < 10) return { name: 'Madrugador', text: 'Arrancas el día con banda sonora.' };
  if (variety <= 0.35) return { name: 'El Coleccionista', text: 'Tienes tus favoritas y las cuidas.' };
  return { name: 'Todoterreno', text: 'Un poco de todo, a cualquier hora. Equilibrio puro.' };
}

export function partOfDay(h: number) {
  if (h < 6) return 'de madrugada';
  if (h < 12) return 'por la mañana';
  if (h < 15) return 'a mediodía';
  if (h < 21) return 'por la tarde';
  return 'por la noche';
}

export const minutes = (ms: number) => Math.round(ms / 60000);
