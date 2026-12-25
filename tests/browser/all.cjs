const assert = require('node:assert/strict');
const { chromium, firefox, webkit } = require('playwright');
const { createServer } = require('./server.cjs');
const { catalog } = require('../../src/examples.js');

(async () => {
  const fixture = createServer();
  const base = await fixture.start();
  const browserType = { chromium, firefox, webkit }[process.env.BROWSER || 'chromium'];
  const browser = await browserType.launch();

  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route('**/fragment-kit.config.json', async route => {
      const response = await route.fetch();
      const cfg = JSON.parse(await response.text());
      cfg.ai.deployments[base + '/'] = { connection: 'direct' };
      await route.fulfill({ response, body: JSON.stringify(cfg) });
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    // 1. Load default sample and verify live Tool Graph rendering
    await page.goto(base + '/');
    await page.locator('body[data-ready="true"]').waitFor();
    await page.locator('#graph-stage svg .gpt-node').first().waitFor();
    assert.equal(await page.locator('#diagnostics-list .diag-ok').count(), 1);
    console.log('Default sample loaded and rendered SVG tool graph');

    // The editor's highlighting and suggestions come from the language spec
    const tokens = await page.evaluate(() => {
      const { editor } = GPTScriptOnline;
      const before = editor.getValue();
      const types = {};
      for (const line of ['Share-Tools: sys.read', 'args: topic: What', 'Global Model: x', 'max_tokens: 5', 'Cache: false', 'Use sys.read on ${topic}']) {
        editor.setValue(line, -1);
        types[line] = editor.session.getTokens(0).map(token => token.type);
      }
      editor.setValue(before, -1);
      return types;
    });
    const directive = value => ['keyword.control.directive', 'punctuation.separator', value];
    assert.deepEqual(tokens, {
      'Share-Tools: sys.read': directive('support.function'),
      'args: topic: What': [...directive('variable.parameter'), 'punctuation.separator', 'string.unquoted'],
      'Global Model: x': directive('entity.name.function'),
      'max_tokens: 5': directive('constant.numeric'),
      'Cache: false': directive('constant.language.boolean'),
      'Use sys.read on ${topic}': ['text', 'support.constant.sys', 'text', 'variable.other.interpolation'],
    });
    console.log('Editor highlights every directive spelling');

    // 2. Edit script to multi-tool with #!node sandbox tool and verify live graph + URL fragment
    const jsScript = [
      'Name: calc',
      'Description: Sums two numbers in an opaque sandbox',
      'Param: a: First number',
      'Param: b: Second number',
      '#!/usr/bin/env node',
      'const total = Number(args.a) + Number(args.b);',
      'workspace.write("./sum.txt", workspace.read("/seed.txt") + total);',
      'try { workspace.write("../up.txt", ""); } catch (error) { console.log(error.message); }',
      'console.log("SUM=" + total);',
    ].join('\n');
    await page.evaluate(src => GPTScriptOnline.editor.setValue(src, -1), jsScript);
    await page.locator('#script-input').fill('a: 19\nb: 23');
    await page.locator('#workspace-file-name').fill('./seed.txt');
    await page.locator('#workspace-file-add').click();
    await page.locator('#workspace-file-content').fill('total ');
    assert.deepEqual(await page.locator('#max-steps').evaluate(input => [input.min, input.max, input.value]), ['1', '50', '12']);
    await page.waitForTimeout(400);
    assert.ok(new URL(page.url()).hash.startsWith('#v1.'));

    // Run sandboxed #!node tool directly (zero LLM needed) and verify opaque worker execution
    await page.locator('#run').click();
    await page.locator('#run-trace .trace-answer').waitFor();
    const jsOut = await page.locator('#run-trace').textContent();
    assert.ok(jsOut.includes('SUM=42'), 'Expected opaque JS worker output SUM=42, got: ' + jsOut);
    await page.locator('#apply-run-files').waitFor({ state: 'visible' });
    await page.locator('#apply-run-files').click();
    assert.ok(jsOut.includes('cannot traverse directories'), jsOut);
    assert.deepEqual(await page.evaluate(() => GPTScriptOnline.snapshot().gptscript.files), { 'seed.txt': 'total ', 'sum.txt': 'total 42' });
    console.log('Sandboxed #!node tool executed in opaque HashBin SDK worker and wrote workspace file');

    // 3. Test multi-tool LLM loop + sys.write + Chat: true with mocked OpenAI API
    let apiCalls = 0;
    await context.route('https://api.openai.com/v1/chat/completions', async route => {
      apiCalls++;
      const body = JSON.parse(route.request().postData() || '{}');
      const last = body.messages[body.messages.length - 1]?.content || '';
      let reply;
      if (apiCalls === 1) {
        reply = '{"tool_calls":[{"id":"c1","name":"sys.write","arguments":{"filename":"report.txt","content":"Mocked result"}}]}';
      } else if (last.includes('Tool results:')) {
        reply = 'Wrote report.txt successfully.';
      } else {
        reply = 'Chat follow-up received: ' + last;
      }
      if (body.stream) {
        const sse = [
          'data: ' + JSON.stringify({ model: 'gpt-4.1-mini-2025-04-14', choices: [{ index: 0, delta: { content: reply }, finish_reason: null }] }),
          'data: ' + JSON.stringify({ model: 'gpt-4.1-mini-2025-04-14', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 } }),
          'data: [DONE]',
          '',
        ].join('\n\n');
        await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'chatcmpl-test',
          model: 'gpt-4.1-mini-2025-04-14',
          choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 },
        }),
      });
    });

    await page.evaluate(async () => {
      const { ai } = GPTScriptOnline.ai;
      ai.connect('openai', 'sk-test-1234567890abcdef');
      ai.consent('OpenAI', true);
      ai.budget.configure({ total: 10, day: 10, month: 10 });
    });

    const chatScript = [
      'Name: writer-chat',
      'Tools: sys.write',
      'Chat: true',
      '',
      'Write a report to report.txt and confirm.',
    ].join('\n');
    await page.evaluate(src => GPTScriptOnline.editor.setValue(src, -1), chatScript);
    await page.locator('#run').click();
    await page.waitForFunction(() => document.getElementById('run-trace').textContent.includes('Wrote report.txt successfully.'));
    assert.ok(await page.locator('#chat-composer').isVisible());

    // Send a follow-up Chat turn
    await page.locator('#chat-input').fill('Great job!');
    await page.locator('#chat-send').click();
    await page.waitForFunction(() => document.getElementById('run-trace').textContent.includes('Chat follow-up received: Great job!'));
    console.log('Multi-tool LLM execution and Chat: true follow-up passed');

    // Opening another document ends the chat of the script it replaces, and clears the error of a link that failed
    const resume = async () => {
      await page.locator('#more-toggle').click();
      await page.locator('#resume-work').click();
      await page.locator('#restore-work').click();
      await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Saved work restored'));
      await page.keyboard.press('Escape'); // The More drawer stays open
    };
    await resume();
    assert.equal(await page.locator('#chat-composer').isVisible(), false);
    assert.equal(await page.evaluate(() => GPTScriptOnline.editor.getValue()), chatScript);
    await page.goto(base + '/?example=missing');
    await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Sample not found'));
    await resume();
    const missing = await page.evaluate(async () => (await import('./vendor/fragment-kit-v0.12.1/src/index.js')).computeCID('x'.repeat(100)));
    await context.route(url => url.pathname.includes(missing), route => route.fulfill({ status: 404, body: '' }));
    await page.goto(base + '/#' + missing);
    await page.locator('body[data-state="error"][data-ready="true"]').waitFor();
    const failure = await page.evaluate(() => document.getElementById('hashbin-status').firstChild.textContent);
    assert.ok(failure && (await page.locator('#status').textContent()).startsWith(failure), failure);
    console.log('Opening a document ends the last one\'s chat and errors');

    // A run that something newer replaced says nothing more; Stop says so
    await page.goto(base + '/?run=0');
    await page.locator('body[data-ready="true"]').waitFor();
    const running = () => page.locator('body[data-state="running"]').waitFor();
    await page.evaluate(() => GPTScriptOnline.editor.setValue('#!node\nawait new Promise(() => {});', -1));
    await page.locator('#run').click();
    await running();
    await page.locator('#run').click();
    await page.waitForTimeout(100);
    await running();
    assert.equal(await page.locator('#stop').isEnabled(), true, 'the second run can be stopped');
    await resume();
    await page.waitForTimeout(100);
    assert.match(await page.locator('#status').textContent(), /^Saved work restored/);
    await page.locator('#run').click();
    await running();
    await page.locator('#stop').click();
    await page.waitForFunction(() => document.getElementById('status').textContent === 'Stopped');
    assert.equal(await page.locator('#stop').isEnabled(), false);
    console.log('Replaced and stopped runs report correctly');

    // 4. Mobile layout check
    const mobilePage = await context.newPage({ viewport: { width: 390, height: 844 } });
    mobilePage.on('pageerror', err => pageErrors.push(err.message));
    await mobilePage.goto(base + '/');
    await mobilePage.locator('body[data-ready="true"]').waitFor();
    await mobilePage.locator('#code-tab').click();
    assert.equal(await mobilePage.locator('#workspace').getAttribute('data-tab'), 'code');
    await mobilePage.locator('#input-tab').click();
    assert.equal(await mobilePage.locator('#workspace').getAttribute('data-tab'), 'input');
    await mobilePage.close();
    console.log('Mobile tabbed layout passed');

    // 5. Gallery page + optional full gallery sample load
    await page.goto(base + '/gallery.html');
    await page.locator('.fk-gallery-card').first().waitFor();
    assert.equal(await page.locator('.fk-gallery-card').count(), catalog.length);
    if (process.env.FULL_GALLERY === '1') {
      for (const sample of catalog) {
        await page.goto(base + '/?example=' + encodeURIComponent(sample.id));
        await page.locator('body[data-ready="true"]').waitFor();
        await page.locator('#graph-stage svg .gpt-node').first().waitFor();
        assert.equal(await page.locator('#diagnostics-list .diag-error').count(), 0, `Sample ${sample.id} had errors`);
      }
      console.log(`All ${catalog.length} gallery examples loaded cleanly`);
    }

    assert.deepEqual(pageErrors, [], 'Unexpected page errors: ' + pageErrors.join('; '));
  } finally {
    await browser.close();
    await new Promise(resolve => fixture.server.close(resolve));
  }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
