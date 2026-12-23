const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium, firefox, webkit } = require('playwright');
const { createServer } = require('./server.cjs');

(async () => {
  const fixture = createServer();
  const base = await fixture.start();
  const browserType = { chromium, firefox, webkit }[process.env.BROWSER || 'chromium'];
  const browser = await browserType.launch();

  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.goto(base + '/?run=0');
    await page.waitForFunction(() => Boolean(globalThis.GPTScriptOnline?.ai));

    // 1. Validate every reference pair in ai-suite.json
    const suite = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../ai-suite.json'), 'utf8'));
    const count = await page.evaluate(async suiteData => {
      const { parseSuite, validateReferences } = await import('./vendor/fragment-kit-v0.12.0/src/ai/index.js');
      for (const c of suiteData.cases) {
        await validateReferences(parseSuite({ ...suiteData, cases: [c] }, GPTScriptOnline.ai.type), GPTScriptOnline.ai.type);
      }
      return suiteData.cases.length;
    }, suite);
    assert.equal(count, suite.cases.length);
    console.log(`${count} GPTScript AI eval reference pairs validated`);

    // 2. Paste handoff flow in Ask panel
    await page.evaluate(() => GPTScriptOnline.editor.setValue('Name: demo\n\nSay hello.', -1));
    await page.locator('#ask-open').click();
    await page.getByLabel('Describe a change').fill('Change hello to hi');
    await page.getByRole('button', { name: 'Copy prompt', exact: true }).click();
    await page.getByLabel('Paste model reply').fill(JSON.stringify({
      summary: 'Update greeting',
      edits: [{ find: 'Say hello.', replace: 'Say hi.' }],
    }));
    await page.getByRole('button', { name: 'Review pasted reply' }).click();
    await page.getByRole('button', { name: 'Accept change' }).click();
    assert.equal(await page.evaluate(() => GPTScriptOnline.editor.getValue()), 'Name: demo\n\nSay hi.');
    assert.equal(new URL(page.url()).searchParams.get('run'), '0');
    console.log('Ask AI paste handoff applied edit cleanly and kept run=0');

    // 3. Gallery chooser fallback
    await page.goto(base + '/gallery.html');
    await page.getByLabel('What do you want to make?', { exact: true }).fill('json');
    await page.getByRole('button', { name: 'Find a starting point' }).click();
    await page.locator('.fk-ai-panel a').first().waitFor();
    assert.equal(await page.locator('#search').count(), 1);
    assert.equal(await page.locator('#tag').count(), 1);

    // 4. Invalid OAuth callback rejection & URL scrubbing
    await page.goto(base + '/?code=untrusted&state=untrusted');
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('original popup'));
    assert.equal(new URL(page.url()).searchParams.has('code'), false);
    console.log('Gallery chooser and invalid callback checks passed');
  } finally {
    await browser.close();
    await new Promise(resolve => fixture.server.close(resolve));
  }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
