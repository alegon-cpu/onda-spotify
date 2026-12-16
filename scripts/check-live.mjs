// Comprueba que Onda funciona de verdad en internet: el buscador de YouTube (api/yt), el catálogo
// de Deezer y la página. Lo lanza GitHub cada día; si algo falla, GitHub te avisa por correo.
//   node scripts/check-live.mjs [https://onda-app.vercel.app]
const SITE = (process.argv[2] || 'https://onda-app.vercel.app').replace(/\/$/, '');
const problems = [];
async function check(name, fn) {
  try {
    await fn();
    console.log(`✔ ${name}`);
  } catch (e) {
    console.log(`✘ ${name}: ${e.message}`);
    problems.push(name);
  }
}
const json = async (url) => {
  const r = await fetch(url, { headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

await check('La página carga', async () => {
  const r = await fetch(`${SITE}/`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  if (!(await r.text()).includes('id="root"')) throw new Error('la página no es la de Onda');
});
await check('version.json', async () => {
  const v = await json(`${SITE}/version.json?t=${Date.now()}`);
  if (!v.version) throw new Error('sin versión');
});
// una búsqueda distinta cada día, para no leer siempre la misma copia guardada
const songs = ['Despacito Luis Fonsi', 'Bohemian Rhapsody Queen', 'Shakira Hips Dont Lie', 'Rosalía Despechá', 'Coldplay Yellow', 'Bad Bunny Tití Me Preguntó', 'Daft Punk Get Lucky'];
const q = songs[new Date().getUTCDate() % songs.length];
await check(`Buscador de YouTube («${q}»)`, async () => {
  const d = await json(`${SITE}/api/yt?q=${encodeURIComponent(q)}`);
  if (!Array.isArray(d.items) || d.items.length < 3) throw new Error(d.error || `solo ${d.items?.length ?? 0} resultados`);
  if (!d.items.every((x) => /^[\w-]{11}$/.test(x.id) && x.durationMs > 0)) throw new Error('resultados sin id o sin duración');
});
await check('Catálogo de Deezer', async () => {
  const d = await json(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=3`);
  if (!d.data?.length) throw new Error('sin resultados');
});

if (problems.length) {
  console.log(`\nFalla: ${problems.join(', ')}`);
  process.exit(1);
}
console.log('\nTodo bien.');
