import fs from 'node:fs/promises';
import { createRequire } from 'node:module';

/* Generates deterministic SVG tool-graph previews for every sample and checks examples/*.gpt sync. */
const require = createRequire(import.meta.url);
const Parser = require('../src/gptscript-parser.js');
const Graph = require('../src/gptscript-graph.js');
const { catalog } = require('../src/examples.js');

const root = new URL('../', import.meta.url);
const checkOnly = process.argv.includes('--check');
const stale = [];

await fs.mkdir(new URL('gallery/previews/', root), { recursive: true });

for (const sample of catalog) {
  const gptPath = new URL(`examples/${sample.id}.gpt`, root);
  const fileText = (await fs.readFile(gptPath, 'utf8')).replace(/\r\n/g, '\n').replace(/\n$/, '');
  if (fileText !== sample.src) {
    throw new Error(`Sample source mismatch between src/examples.js and examples/${sample.id}.gpt.`);
  }
  const parsed = Parser.parseGPTScript(sample.src);
  if (!parsed.ok) {
    throw new Error(`Sample "${sample.id}" has parse errors: ${parsed.diagnostics.map(d => d.message).join('; ')}`);
  }
  const { svg } = Graph.renderToolGraph(parsed, { minWidth: 520, minHeight: 280 });
  const target = new URL(`gallery/previews/${sample.id}.svg`, root);
  if (checkOnly) {
    const existing = await fs.readFile(target, 'utf8').catch(() => '');
    if (existing !== svg) stale.push(sample.id);
  } else {
    await fs.writeFile(target, svg);
  }
}

if (stale.length) throw new Error('SVG previews are stale for ' + stale.join(', ') + '. Run npm run gallery:previews.');
console.log(`Checked/rendered ${catalog.length} GPTScript SVG previews.`);
