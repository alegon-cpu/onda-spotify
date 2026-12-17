// Después de compilar la app de PC en Rust (desktop-rs: npm run dist), deja su instalador en
// instaladores/Onda-Setup-X.exe, que es lo que sube scripts/release-apps.mjs.
// Comprueba antes que las tres versiones de la app de PC coinciden.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const rs = join(root, 'desktop-rs');
const version = JSON.parse(readFileSync(join(rs, 'package.json'), 'utf8')).version;
const conf = JSON.parse(readFileSync(join(rs, 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
const cargo = /^version = "([\d.]+)"/m.exec(readFileSync(join(rs, 'src-tauri', 'Cargo.toml'), 'utf8'))?.[1];
for (const [what, v] of [['tauri.conf.json', conf], ['Cargo.toml', cargo]])
  if (v !== version) throw new Error(`${what} dice ${v} y desktop-rs/package.json ${version}: tienen que ser iguales.`);

const built = join(rs, 'src-tauri', 'target', 'release', 'bundle', 'nsis', `Onda_${version}_x64-setup.exe`);
if (!existsSync(built)) throw new Error(`Falta ${built}: compila antes con «npm run dist» en desktop-rs.`);
mkdirSync(join(root, 'instaladores'), { recursive: true });
const out = join(root, 'instaladores', `Onda-Setup-${version}.exe`);
copyFileSync(built, out);
console.log(`Instalador de PC ${version}: ${(statSync(out).size / 1048576).toFixed(1)} MB → ${out}`);
