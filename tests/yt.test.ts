// Pruebas del lector de resultados de YouTube (lo que más se rompe cuando YouTube cambia su web).
// Se ejecutan con «npm test» (Node las entiende sin instalar nada).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResults } from '../api/yt.ts';

const page = (data: unknown) => `<html><script>var ytInitialData = ${JSON.stringify(data)};</script></html>`;

test('formato clásico (videoRenderer)', () => {
  const hits = parseResults(
    page({
      contents: [
        { videoRenderer: { videoId: 'abcdefghijk', title: { runs: [{ text: 'Canción' }] }, ownerText: { runs: [{ text: 'Artista' }] }, lengthText: { simpleText: '3:25' } } },
        // un directo (sin duración) no vale
        { videoRenderer: { videoId: 'directo0000', title: { simpleText: 'En directo' } } },
      ],
    }),
  );
  assert.deepEqual(hits, [{ id: 'abcdefghijk', title: 'Canción', channel: 'Artista', durationMs: 205_000 }]);
});

test('formato nuevo (lockupViewModel)', () => {
  const hits = parseResults(
    page({
      a: {
        lockupViewModel: {
          contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
          contentId: 'zyxwvutsrqp',
          contentImage: { overlays: [{ badge: { text: '1:02:03' } }] },
          metadata: {
            lockupMetadataViewModel: {
              title: { content: 'Disco entero' },
              image: { decoratedAvatarViewModel: { a11yLabel: 'Ir al canal Grupo' } },
            },
          },
        },
      },
    }),
  );
  assert.deepEqual(hits, [{ id: 'zyxwvutsrqp', title: 'Disco entero', channel: 'Grupo', durationMs: 3_723_000 }]);
});

test('página sin resultados legibles da error claro', () => {
  assert.throws(() => parseResults('<html>consent</html>'), /No he podido leer/);
});
