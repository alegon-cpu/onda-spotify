import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtTime } from '../src/lib/format.ts';
import { parseLrc } from '../src/lib/lyrics.ts';

test('fmtTime', () => {
  assert.equal(fmtTime(0), '0:00');
  assert.equal(fmtTime(65_000), '1:05');
  assert.equal(fmtTime(3_725_000), '1:02:05');
  assert.equal(fmtTime(-5), '0:00');
});

test('parseLrc: letras sincronizadas, ordenadas y con varias marcas', () => {
  const l = parseLrc('[00:12.50]Hola\n[00:05.00][00:20.00]Coro\nsin marca');
  assert.deepEqual(l, [
    { ms: 5000, text: 'Coro' },
    { ms: 12500, text: 'Hola' },
    { ms: 20000, text: 'Coro' },
  ]);
});
