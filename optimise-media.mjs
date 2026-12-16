// Keep uploads editable in Pages CMS. Serve smaller, content-addressed files in the built site.
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import sharp from 'sharp';

const root = 'dist';
const pages = new Map();
for (const path of await readdir(root, { recursive: true })) {
  if (path.endsWith('.html')) pages.set(path, await readFile(join(root, path), 'utf8'));
}
const html = [...pages.values()].join('\n');
let saved = 0;
for (const name of await readdir(join(root, 'images'))) {
  if (!/\.(?:png|jpe?g)$/i.test(name) || name === 'portfolio-vinyl.png') continue;
  const source = '/images/' + name;
  const refs = [...new Set([source, source.replaceAll(' ', '%20')])].filter(ref => html.includes(ref + '"'));
  if (!refs.length) continue;
  const input = await readFile(join(root, 'images', name));
  if (input.length < 180000) continue;
  const image = sharp(input);
  const { pages: frames } = await image.metadata();
  if (frames > 1) continue;
  const output = await image.rotate().resize({width: 1800, height: 2000, fit:'inside', withoutEnlargement:true})
    .webp({ quality: name.toLowerCase().endsWith('.png') ? 91 : 86, smartSubsample:true }).toBuffer();
  if (output.length >= input.length * .92) continue;
  const target = '/images/' + createHash('sha256').update(output).digest('hex').slice(0, 20) + '.webp';
  await writeFile(join(root, target), output);
  for (const [path, markup] of pages) {
    let next = markup;
    for (const ref of refs) next = next.replaceAll(ref + '"', target + '"');
    pages.set(path, next);
  }
  saved += input.length - output.length;
}
for (const [path, markup] of pages) await writeFile(join(root, path), markup);
console.log('Unique image bytes saved:', saved);
