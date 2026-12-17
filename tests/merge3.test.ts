import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merge3 } from '../src/lib/merge3.ts';

const t = (id: string) => ({ id, title: id, artist: 'x', thumb: '', durationMs: 0 });
const ids = (l: { id: string }[]) => l.map((x) => x.id).join(',');

test('merge3: lo que añaden dos personas a la vez se queda', () => {
  const base = ['yt:a', 'yt:b'];
  const remote = [t('a'), t('b'), t('c')]; // otra persona añadió c
  const local = [t('a'), t('b'), t('d')]; // aquí se añadió d
  assert.equal(ids(merge3(remote, local, base)), 'a,b,c,d');
});

test('merge3: lo que quitas aquí se quita, aunque en la nube siga', () => {
  const base = ['yt:a', 'yt:b', 'yt:c'];
  const remote = [t('a'), t('b'), t('c'), t('e')];
  const local = [t('a'), t('c')]; // aquí se quitó b
  assert.equal(ids(merge3(remote, local, base)), 'a,c,e');
});

test('merge3: lo que otro quitó no vuelve', () => {
  const base = ['yt:a', 'yt:b'];
  const remote = [t('a')]; // otra persona quitó b
  const local = [t('a'), t('b')]; // aquí no se tocó
  assert.equal(ids(merge3(remote, local, base)), 'a');
});

test('merge3: sin base (primera vez), manda lo de aquí', () => {
  assert.equal(ids(merge3([t('z')], [t('a')], undefined)), 'a');
});
