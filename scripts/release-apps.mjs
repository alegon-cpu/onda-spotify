// Sube el .apk y el instalador de PC a GitHub Releases, de donde los baja la propia app al pulsar
// «Actualizar». Solo hace falta cuando cambia la app instalada (código de desktop/ o de
// mobile/android/), es decir, cuando sube la versión de desktop/package.json. Si esa versión ya está
// subida, no hace nada: la versión nueva es solo web y se actualiza recargando, sin descargas.
//
// En dos pasos, para que la app esté para bajar justo cuando la web avisa:
//   node scripts/release-apps.mjs           1) antes del git push: sube los archivos (borrador)
//   git push                                2) publica la web
//   node scripts/release-apps.mjs publish   3) justo después: la versión pasa a ser la última
//
// Usa instaladores/Onda-X.apk y Onda-Setup-X.exe (X = versión de la app) y el programa gh con la
// sesión de GitHub iniciada.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (...p) => readFileSync(join(root, ...p), 'utf8');
const web = JSON.parse(read('package.json')).version;
const version = JSON.parse(read('desktop', 'package.json')).version;

// La app de Android tiene que ir con el mismo número que la de PC
const mobile = JSON.parse(read('mobile', 'package.json')).version;
const ua = /OndaApp\/([\d.]+)/.exec(read('mobile', 'capacitor.config.json'))?.[1];
const gradle = /versionName "([\d.]+)"/.exec(read('mobile', 'android', 'app', 'build.gradle'))?.[1];
for (const [what, v] of [['mobile/package.json', mobile], ['capacitor.config.json', ua], ['build.gradle', gradle]])
  if (v !== version) throw new Error(`${what} dice ${v} y desktop/package.json ${version}: tienen que ser iguales.`);

const changelog = JSON.parse(read('src', 'changelog.json'));
const notes = (changelog.find((c) => c.version === web)?.notes ?? []).map((n) => `- ${n}`).join('\n');

const repo = 'alegon-cpu/onda-spotify';
const tag = `v${version}`;
const gh = (...a) => execFileSync('gh', a, { stdio: 'inherit' });
const exists = (() => {
  try {
    execFileSync('gh', ['release', 'view', tag, '-R', repo, '--json', 'isDraft', '-q', '.isDraft'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
})();
const isDraft = exists && execFileSync('gh', ['release', 'view', tag, '-R', repo, '--json', 'isDraft', '-q', '.isDraft']).toString().trim() === 'true';

if (process.argv[2] === 'publish') {
  if (!isDraft) {
    console.log(`La app ${version} ya estaba publicada: esta versión es solo web, nada que hacer.`);
    process.exit(0);
  }
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();
  gh('release', 'edit', tag, '-R', repo, '--draft=false', '--latest', '--target', sha);
  console.log(`Publicada ${tag}`);
  process.exit(0);
}

if (exists) {
  console.log(`La app ${version} ya está en GitHub: esta versión (${web}) es solo web, no se sube nada.`);
  process.exit(0);
}

const apk = join(root, 'instaladores', `Onda-${version}.apk`);
const exe = join(root, 'instaladores', `Onda-Setup-${version}.exe`);
for (const f of [apk, exe]) if (!existsSync(f)) throw new Error(`Falta ${f}`);

// Nombres fijos: la app siempre baja .../releases/latest/download/Onda.apk (y Onda-Setup.exe)
const tmp = mkdtempSync(join(tmpdir(), 'onda-rel-'));
const fixedApk = join(tmp, 'Onda.apk');
const fixedExe = join(tmp, 'Onda-Setup.exe');
copyFileSync(apk, fixedApk);
copyFileSync(exe, fixedExe);
// actualización pequeña del PC (si se preparó con scripts/pack-asar.mjs)
const asarGz = join(root, 'instaladores', `Onda-app-${version}.asar.gz`);
const extra = [];
if (existsSync(asarGz)) {
  extra.push(join(tmp, 'Onda-app.asar.gz'));
  copyFileSync(asarGz, extra[0]);
}

try {
  gh('release', 'create', tag, fixedApk, fixedExe, ...extra, '-R', repo, '--title', `Onda ${version}`, '--notes', notes || `Onda ${version}`, '--draft');
  console.log(`Subida ${tag} como borrador: Onda.apk y Onda-Setup.exe`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
