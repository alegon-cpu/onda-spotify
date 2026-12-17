// Después de «npm run dist» (en desktop/): prepara la actualización pequeña del PC.
// Comprime el código de Onda para PC (resources/app.asar) en instaladores/Onda-app-X.asar.gz y apunta
// en desktop/app-asar.json su versión, la de Electron y su huella SHA-256. La web lo publica en
// /version.json y la app de PC, si tiene el mismo Electron, baja solo eso en vez del instalador entero.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, constants } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const version = JSON.parse(readFileSync(join(root, 'desktop', 'package.json'), 'utf8')).version;
const electron = JSON.parse(readFileSync(join(root, 'desktop', 'node_modules', 'electron', 'package.json'), 'utf8')).version;
const asar = join(root, 'desktop', 'release', 'win-unpacked', 'resources', 'app.asar');
if (!existsSync(asar)) throw new Error(`Falta ${asar}: ejecuta antes «npm run dist» en desktop/`);

const gz = gzipSync(readFileSync(asar), { level: constants.Z_BEST_COMPRESSION });
mkdirSync(join(root, 'instaladores'), { recursive: true });
writeFileSync(join(root, 'instaladores', `Onda-app-${version}.asar.gz`), gz);
const sha256 = createHash('sha256').update(gz).digest('hex');
writeFileSync(join(root, 'desktop', 'app-asar.json'), JSON.stringify({ version, electron, sha256, size: gz.length }, null, 2) + '\n');
console.log(`Actualización pequeña ${version} (Electron ${electron}): ${(gz.length / 1e6).toFixed(1)} MB`);
