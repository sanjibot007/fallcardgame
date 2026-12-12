// Runs in Cloudflare Builds after Git checkout. No credentials or network access.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(directory);
const approved = {};
const pattern = /^(windows|webgl)\/(artwork|figure)-[a-zA-Z0-9-]+\.bundle$/;
for (const platform of ['windows', 'webgl']) {
  const folder = path.join(root, platform);
  for (const name of fs.readdirSync(folder).filter(name => name.endsWith('.bundle')).sort()) {
    const relative = platform + '/' + name;
    const file = path.join(folder, name);
    const stat = fs.lstatSync(file);
    if (!pattern.test(relative) || !stat.isFile() || stat.size <= 0 || stat.size >= 100_000_000)
      throw new Error('Invalid or oversized bundle: ' + relative);
    const hash = crypto.createHash('sha256');
    let first = true;
    for await (const chunk of fs.createReadStream(file)) {
      if (first && chunk.subarray(0, 7).toString() !== 'UnityFS')
        throw new Error('Expected binary AssetBundle, not a Git LFS pointer: ' + relative);
      first = false;
      hash.update(chunk);
    }
    approved[relative] = [stat.size, hash.digest('hex')];
  }
  const catalog = JSON.parse(fs.readFileSync(path.join(folder, 'content-catalog.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (catalog.version !== 1 || catalog.platform !== platform) throw new Error('Invalid platform catalog');
  const keys = new Set();
  for (const entry of catalog.assets) {
    if (!entry.file.startsWith(platform + '/') || !approved[entry.file])
      throw new Error('Referenced bundle is missing: ' + entry.file);
    keys.add(entry.key);
  }
  for (const card of catalog.cards)
    for (const key of [card.artwork, card.artworkSd, card.figure].filter(Boolean))
      if (!keys.has(key)) throw new Error('Missing HD/SD/model reference');
}
const template = fs.readFileSync(path.join(directory, 'worker.template.mjs'), 'utf8');
if (template.split('__ASSET_ALLOWLIST__').length !== 2) throw new Error('Invalid Worker template');
fs.writeFileSync(path.join(directory, 'worker.mjs'), template.replace('__ASSET_ALLOWLIST__', JSON.stringify(approved, null, 2)));
console.log(`Worker ready: ${Object.keys(approved).length} approved binary bundles, including HD, SD and older versions.`);
