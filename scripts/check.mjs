import fs from 'node:fs/promises';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

/* Runs every static check at once and reports all failures, not only the first. */
const root = new URL('../', import.meta.url);
const run = promisify(execFile);
const at = path => fileURLToPath(new URL(path, root));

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

// Half the cores: the vendored kit's own check runs beside this one and starts workers too.
async function checkSyntax() {
  const queue = (await walk('')).filter(name => /\.(?:js|mjs|cjs)$/.test(name));
  const total = queue.length;
  const failures = [];
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      await run(process.execPath, ['--check', at(file)]).catch(error => failures.push(error.stderr || error.message));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(os.availableParallelism() / 2)) }, worker));
  if (failures.length) throw new Error(failures.join('\n'));
  return `Syntax of ${total} scripts is valid.`;
}

const script = (path, ...args) => async () => {
  const { stdout } = await run(process.execPath, [at(path), ...args], { cwd: at('') });
  return stdout.trim();
};

const checks = {
  syntax: checkSyntax,
  lint: script('node_modules/eslint/bin/eslint.js', '.'),
  duplication: script('node_modules/jscpd/run-jscpd.js', 'src', 'scripts', '--silent'),
  examples: script('scripts/render-examples.mjs', '--check'),
  previews: script('scripts/render-previews.mjs', '--check'),
  gallery: script('scripts/render-gallery.mjs', '--check'),
  CSP: script('scripts/render-csp.mjs', '--check'),
  docs: script('scripts/render-docs.mjs', '--check'),
  offline: script('scripts/update-offline.mjs', '--check'),
  'Fragment Kit': script('vendor/fragment-kit-v0.12.1/tools/check.mjs', '--config', at('fragment-kit.config.json')),
};

const results = await Promise.all(Object.entries(checks).map(async ([name, check]) => {
  try { return { name, output: await check() }; }
  catch (error) { return { name, failed: true, output: [error.stdout, error.stderr || error.message].filter(Boolean).join('\n').trim() }; }
}));

for (const { name, failed, output } of results) {
  if (failed) console.error(`${name} check failed:\n${output}`);
  else if (output) console.log(output);
}
const failed = results.filter(result => result.failed).map(result => result.name);
if (failed.length) {
  console.error(`Failed: ${failed.join(', ')}.`);
  process.exitCode = 1;
} else {
  console.log(`${Object.keys(checks).join(', ')} checks passed.`);
}
