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

test('CSV de Exportify en español: no confunde «URI de la canción» con el nombre', () => {
  const es =
    '"URI de la canción","Nombre de la canción","URI(s) del artista","Nombre(s) del artista","URI del álbum","Nombre del álbum","URI(s) del artista del álbum","Nombre(s) del artista del álbum","Fecha de lanzamiento del álbum","Duración de la canción (ms)"\n' +
    '"spotify:track:0vHJupzsREkNskbkuSiwF1","Let It Happen","spotify:artist:5INjqkS1o8h1imAzPqGZBb","Tame Impala, Otro","spotify:album:1","Currents","spotify:artist:5INjqkS1o8h1imAzPqGZBb","Varios","2015","467000"\n';
  assert.deepEqual(parseCsv(es), [{ title: 'Let It Happen', artist: 'Tame Impala', durationMs: 467000 }]);
  const en =
    '"Track URI","Track Name","Artist URI(s)","Artist Name(s)","Album URI","Album Name","Album Artist URI(s)","Album Artist Name(s)","Track Duration (ms)"\n' +
    '"spotify:track:1","Feelings","spotify:artist:2","STRFKR","spotify:album:3","Parallel","spotify:artist:2","Varios","213000"\n';
  assert.deepEqual(parseCsv(en), [{ title: 'Feelings', artist: 'STRFKR', durationMs: 213000 }]);
  const fr = '"URI du titre","Nom du titre","URI(s) de l\'artiste","Nom(s) de l\'artiste","Durée du titre (ms)"\n"spotify:track:1","Titre","spotify:artist:2","Artiste","200000"\n';
  assert.deepEqual(parseCsv(fr), [{ title: 'Titre', artist: 'Artiste', durationMs: 200000 }]);
});
