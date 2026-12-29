import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { companionVersion } from './companion-version.mjs';
import { BUNDLE, INSTALLER, readZip } from './build-windows.mjs';

// The folder to check: dist/download, where the stage scripts put it, or the one given.
const directory = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../dist/download'));
const version = companionVersion();
const manifest = JSON.parse(await fs.readFile(path.join(directory, 'windows-release.json'), 'utf8').catch(() => {
  throw Error('Stage the Windows download first: npm run build:windows, then node scripts/stage-windows-download.mjs.');
}));
if (manifest.version !== version || manifest.architecture !== 'x64' || manifest.file !== `BeeDazzle-windows-${version}-x64.zip` || !/^[a-f0-9]{64}$/.test(manifest.sha256) || typeof manifest.signed !== 'boolean') {
  throw Error(`Unexpected Windows release manifest; the website expects BeeDazzle ${version} for x64. Stage it again.`);
}
// Nothing signs the Windows build yet, so a manifest that says otherwise is wrong.
if (manifest.signed) throw Error('The Windows manifest claims an Authenticode signature, but the build is not signed.');
const bytes = await fs.readFile(path.join(directory, manifest.file));
if (createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) throw Error('The Windows download does not match its SHA-256 manifest.');
// The app updates itself with the installer it carries: it must be this checkout's, which the website serves.
const carried = readZip(bytes).find((e) => e.name === `${BUNDLE}/${INSTALLER.name}` && !e.dir);
if (!carried || !carried.read().equals(await fs.readFile(path.resolve(import.meta.dirname, '..', INSTALLER.source)))) throw Error(`The Windows download does not carry ${INSTALLER.source}. Build and stage it again.`);
console.log(`Verified ${manifest.file} (${bytes.length} bytes).`);
