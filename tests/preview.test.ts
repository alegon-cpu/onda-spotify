import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPreview, previewHtml } from '../middleware.ts';

const fakeFetch = (async (url: string) => {
  if (url.includes('/lists/abc123456')) {
    return new Response(
      JSON.stringify({
        fields: {
          name: { stringValue: 'Verano <2026>' },
          ownerName: { stringValue: 'Lucía' },
          n: { integerValue: '12' },
          cover: { stringValue: '' },
          tracks: { arrayValue: { values: [{ mapValue: { fields: { id: { stringValue: 'dQw4w9WgXcQ' }, cover: { stringValue: 'https://cdn-images.dzcdn.net/x.jpg' } } } }] } },
        },
      }),
    );
  }
  return new Response('', { status: 404 });
}) as typeof fetch;

test('vista previa de una lista: nombre, dueño, canciones y portada', async () => {
  const pv = await buildPreview('https://onda-app.vercel.app/?l=abc123456', fakeFetch);
  assert.ok(pv);
  assert.equal(pv.title, 'Verano <2026>');
  assert.match(pv.description, /Lista de Lucía · 12 canciones/);
  assert.equal(pv.image, 'https://cdn-images.dzcdn.net/x.jpg');
  const html = previewHtml(pv, 'https://onda-app.vercel.app/?l=abc123456');
  assert.match(html, /og:title" content="Verano &lt;2026&gt;"/);
});

test('vista previa: canción, sala y perfil sin leer nada', async () => {
  const song = await buildPreview('https://onda-app.vercel.app/?c=Hola&a=Yo&yt=dQw4w9WgXcQ', fakeFetch);
  assert.equal(song?.title, 'Hola · Yo');
  assert.equal(song?.image, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal((await buildPreview('https://onda-app.vercel.app/?sala=ABC123', fakeFetch))?.title, 'Únete a mi sala en Onda');
  assert.equal((await buildPreview('https://onda-app.vercel.app/?u=pepito', fakeFetch))?.title, '@pepito en Onda');
  assert.equal(await buildPreview('https://onda-app.vercel.app/?l=noexiste99', fakeFetch), null);
  assert.equal(await buildPreview('https://onda-app.vercel.app/', fakeFetch), null);
});
