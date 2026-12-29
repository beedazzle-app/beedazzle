#!/usr/bin/env node
// Format the existing transparent cat-bee artwork for each shipped icon surface.
//   node scripts/render-icons.mjs [folder]    also writes the website's brand images into that folder
import fs from 'node:fs';
import path from 'node:path';
import { pngIcon } from './build-windows.mjs';

const root = path.resolve(import.meta.dirname, '..');
const brand = process.argv[2] && path.resolve(process.argv[2]);
const source = fs.readFileSync(path.join(root, 'desktop/assets/CatBee.png'));
function write(file, bytes) {
  const target = path.resolve(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes);
  console.log(file);
}
const rendered = new Map();
const png = size => {
  if (!rendered.has(size)) rendered.set(size, pngIcon(source, size));
  return rendered.get(size);
};
write('desktop/assets/BeeDazzle.png', source);
for (const size of [16, 32, 48, 128]) write(`extension/icons/icon-${size}.png`, png(size));
write('extension/icons/cat-bee.png', png(256));
write('store/images/icon-store.png', png(128));
function svg(size, pixels = 128) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${size}" height="${size}"><image width="256" height="256" href="data:image/png;base64,${png(pixels).toString('base64')}"/></svg>\n`;
}
for (const file of ['extension/icons/icon.svg', 'extension/icons/icon-small.svg']) write(file, svg(32));
if (brand) {
  for (const [file, size] of [['cat-bee.png', 256], ['favicon-32.png', 32], ['apple-touch-icon.png', 180]]) write(path.join(brand, file), png(size));
  for (const file of ['mark.svg', 'favicon.svg', 'beedazzle.svg']) write(path.join(brand, file), svg(32, 256));
}
