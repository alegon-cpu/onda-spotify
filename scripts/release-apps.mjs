// Sube el .apk y el instalador de PC de esta versión a GitHub Releases, de donde los baja la propia
// app al pulsar «Actualizar». En dos pasos, para que la app esté para bajar justo cuando la web avisa:
//
//   node scripts/release-apps.mjs           1) antes del git push: sube los archivos (borrador)
//   git push                                2) publica la web
//   node scripts/release-apps.mjs publish   3) justo después: la versión pasa a ser la última
//
// Usa los archivos de instaladores/ (Onda-X.apk y Onda-Setup-X.exe) y necesita el programa gh
// con la sesión de GitHub iniciada.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const changelog = JSON.parse(readFileSync(join(root, 'src', 'changelog.json'), 'utf8'));
const notes = (changelog.find((c) => c.version === version)?.notes ?? []).map((n) => `- ${n}`).join('\n');

const repo = 'alegon-cpu/onda-spotify';
const tag = `v${version}`;
const gh = (...a) => execFileSync('gh', a, { stdio: 'inherit' });

if (process.argv[2] === 'publish') {
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();
  gh('release', 'edit', tag, '-R', repo, '--draft=false', '--latest', '--target', sha);
  console.log(`Publicada ${tag}`);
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

try {
  gh('release', 'create', tag, fixedApk, fixedExe, '-R', repo, '--title', `Onda ${version}`, '--notes', notes || `Onda ${version}`, '--draft');
  console.log(`Subida ${tag} como borrador: Onda.apk y Onda-Setup.exe`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
