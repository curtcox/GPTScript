import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);

async function walk(directory) {
  const result = [];
  for (const entry of await fs.readdir(new URL(directory, root), { withFileTypes: true })) {
    if (['node_modules', '.git', '__pycache__', 'test-results', '.ai-local'].includes(entry.name)) continue;
    const rel = directory + entry.name;
    if (entry.isDirectory()) result.push(...await walk(rel + '/'));
    else result.push(rel);
  }
  return result;
}

const files = await walk('');
for (const file of files.filter(name => /\.(?:js|mjs|cjs)$/.test(name))) {
  execFileSync(process.execPath, ['--check', new URL(file, root).pathname]);
}

execFileSync(process.execPath, [new URL('scripts/render-previews.mjs', root).pathname, '--check'], { stdio: 'inherit' });
execFileSync(process.execPath, [new URL('scripts/render-gallery.mjs', root).pathname, '--check'], { stdio: 'inherit' });
execFileSync(process.execPath, [new URL('scripts/render-docs.mjs', root).pathname, '--check'], { stdio: 'inherit' });
execFileSync(process.execPath, [new URL('scripts/update-offline.mjs', root).pathname, '--check'], { stdio: 'inherit' });
execFileSync(process.execPath, [new URL('vendor/fragment-kit-v0.12.0/tools/check.mjs', root).pathname, '--config', new URL('fragment-kit.config.json', root).pathname], { stdio: 'inherit' });

console.log('Syntax, previews, gallery, docs, offline and Fragment Kit checks passed.');
