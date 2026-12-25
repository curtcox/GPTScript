import fs from 'node:fs/promises';
import { createRequire } from 'node:module';

const { catalog } = createRequire(import.meta.url)('./src/examples.js');
const root = new URL('./', import.meta.url);

export default {
  catalog: catalog.map(sample => ({
    id: sample.id,
    title: sample.label,
    tags: sample.tags,
    description: sample.description,
    document: {
      src: sample.src,
      gptscript: { input: sample.input || '', files: sample.files || {}, maxSteps: 12 },
    },
    cover: 'gallery/previews/' + sample.id + '.svg',
  })),
  output: 'gallery/covers',
  dependencies: [
    'src/examples.js',
    'src/gptscript-language.js',
    'src/gptscript-parser.js',
    'src/gptscript-graph.js',
    'scripts/render-previews.mjs',
    ...catalog.map(sample => 'gallery/previews/' + sample.id + '.svg'),
  ],
  async renderCover(page, example) {
    const svg = await fs.readFile(new URL(example.cover, root), 'utf8');
    await page.setContent(
      '<!doctype html><style>html,body{margin:0;padding:12px;background:#f8f9fd;display:inline-block}svg{display:block}</style>' + svg
    );
    return page.locator('svg');
  },
};
