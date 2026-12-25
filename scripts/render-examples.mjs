import fs from 'node:fs/promises';

/* Writes src/examples.js from examples/catalog.json and the examples/*.gpt it names; --check fails if it is stale. */
const root = new URL('../', import.meta.url);
const read = path => fs.readFile(new URL(path, root), 'utf8');

const entries = JSON.parse(await read('examples/catalog.json'));
const listed = entries.map(entry => entry.id + '.gpt').sort();
const present = (await fs.readdir(new URL('examples/', root))).filter(name => name.endsWith('.gpt')).sort();
if (listed.join() !== present.join()) throw new Error(`examples/catalog.json lists ${listed.join(', ')} but examples/ has ${present.join(', ')}.`);

const catalog = await Promise.all(entries.map(async entry => ({
  ...entry,
  src: (await read(`examples/${entry.id}.gpt`)).replace(/\r\n/g, '\n').replace(/\n$/, ''),
})));

const page = `/* The sample catalog. Generated from examples/catalog.json and examples/*.gpt by npm run examples. */
(() => {
  const catalog = ${JSON.stringify(catalog, null, 2).replace(/\n/g, '\n  ')};

  const GPTScriptExamples = { catalog };
  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptExamples;
  else globalThis.GPTScriptExamples = GPTScriptExamples;
})();
`;

if (process.argv.includes('--check')) {
  if (await read('src/examples.js').catch(() => '') !== page) throw new Error('src/examples.js is stale. Run npm run examples.');
} else {
  await fs.writeFile(new URL('src/examples.js', root), page);
}
console.log(`src/examples.js has the ${catalog.length} samples in examples/.`);
