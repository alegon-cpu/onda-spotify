import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseM3u } from '../src/lib/listFiles.ts';

test('CSV de Exportify, de TuneMyMusic y con punto y coma', () => {
  const exportify = 'Track URI,Track Name,Artist Name(s),Album Name,Duration (ms)\nspotify:track:1,"Song, with comma","Queen, David Bowie",Hot Space,248000\n';
  assert.deepEqual(parseCsv(exportify), [{ title: 'Song, with comma', artist: 'Queen', durationMs: 248000 }]);
  const tmm = '﻿Track name,Artist name,Album,Playlist name\nBohemian Rhapsody,Queen,A Night at the Opera,Mi lista\n';
  assert.deepEqual(parseCsv(tmm), [{ title: 'Bohemian Rhapsody', artist: 'Queen', durationMs: 0 }]);
  const es = 'Título;Artista;Duración\r\nDespacito;Luis Fonsi;3:48\r\n';
  assert.deepEqual(parseCsv(es), [{ title: 'Despacito', artist: 'Luis Fonsi', durationMs: 228000 }]);
});

test('M3U con y sin #EXTINF', () => {
  const m3u = '#EXTM3U\n#EXTINF:215,Daft Punk - One More Time\nC:\\Music\\x.mp3\nmusic/02 - Radiohead - Creep.mp3\n';
  assert.deepEqual(parseM3u(m3u), [
    { artist: 'Daft Punk', title: 'One More Time', durationMs: 215000 },
    { artist: 'Radiohead', title: 'Creep', durationMs: 0 },
  ]);
});
