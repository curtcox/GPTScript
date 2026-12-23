import { test } from '@playwright/test';
import { createRequire } from 'node:module';

const manifest = createRequire(import.meta.url)('./offline-assets.js');
test.setTimeout(120000);

export default {
  ready: 'body[data-ready="true"]',
  editor: '#editor',
  status: '#status',
  draftKey: 'gptscriptonline:work',
  more: '#more-toggle',
  share: '#share-open',
  qr: '#qr-open',
  tabs: ['Code', 'Output'],
  example: 'hello-world',
  cachePrefix: manifest.version,
  offlineAsset: 'src/app.css',
  kitURL: './vendor/fragment-kit-v0.12.0/src/index.js',
  getSource: page => page.evaluate(() => GPTScriptOnline.editor.getValue()),
  getDocument: page => page.evaluate(() => GPTScriptOnline.snapshot()),
  edit: (page, src) => page.evaluate(val => GPTScriptOnline.editor.setValue(val, -1), src),
  openMore: async page => {
    if (!await page.locator('#fk-more-drawer').isVisible()) await page.locator('#more-toggle').click();
  },
  configureHashBin: async (context, clientId) => {
    await context.route('**/', async route => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body: (await response.text()).replace(
          /name="hashbin-client-id" content="[^"]*"/,
          `name="hashbin-client-id" content="${clientId}"`
        ),
      });
    });
  },
  build: (page, doc, canonical = false) => page.evaluate(async ({ doc, canonical }) => {
    const { urlState, config } = await import('./src/fragment-config.mjs');
    return urlState.build(doc, canonical ? { url: config.canonicalOrigin } : {}).href;
  }, { doc, canonical }),
};
