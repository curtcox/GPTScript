/* "Report a problem" as this app sets it up: what a report holds after real use, opened as its owner would. */
const { chromium, firefox, webkit } = require('playwright');
const assert = require('node:assert/strict');
const KIT = '../../vendor/fragment-kit-v0.12.0';
const base = process.env.FRAGMENT_KIT_BASE_URL || process.argv[2] || 'http://127.0.0.1:8000/', engine = process.env.BROWSER || 'chromium';
const PLANTED = ['plantedname', 'planted words typed in', 'planted-file.txt', 'sk-planted1234567890abcdef', 'someone@planted.example', 'compressed=', 'doc='];
const [NAME, TYPED, FILE, KEY, EMAIL] = PLANTED;

(async () => {
  const { fakeReportsRelay } = await import(KIT + '/testing/fixtures/fake-reports-relay.mjs');
  const browser = await { chromium, firefox, webkit }[engine].launch();
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' }), relay = await fakeReportsRelay(context);
    await context.route(/\/src\/core\/config\.js$/, async route => {
      const response = await route.fetch(), body = await response.text(), call = 'validateFeedbackConfig(input.feedback)';
      const problemReports = { ...relay.settings, deployments: [base] };
      await route.fulfill({ response, body: body.replace(call, `validateFeedbackConfig({ ...input.feedback, problemReports: ${JSON.stringify(problemReports)} })`) });
    });
    const page = await context.newPage(), status = text => page.waitForFunction(value => document.getElementById('status').textContent.startsWith(value), text, { timeout: 120000 });
    // A script with an input and a file, that runs, and then one that can't, all the person's own.
    await page.goto(base + '?run=0'); await page.waitForSelector('body[data-ready="true"]');
    const write = src => page.evaluate(([src, input]) => { GPTScriptOnline.editor.setValue(src, -1); const node = document.getElementById('script-input'); node.value = input; node.dispatchEvent(new Event('input')); }, [src, TYPED + ' ' + KEY]);
    await page.evaluate(name => { document.getElementById('workspace-file-name').value = name; document.getElementById('workspace-file-add').click(); }, FILE);
    await write(`Name: ${NAME}\n\n#!sys.echo\n${TYPED} ${EMAIL}\n`); await page.click('#run'); await status('Finished');
    await write(`Name: ${NAME}\n\nSay ${TYPED}\n`); await page.click('#run'); await page.waitForSelector('body[data-state="error"]');
    assert.equal(await page.locator('.fk-report-error').count(), 0, 'what a script needs is not offered as a defect');
    // A defect in the app, whose message repeats the script, its input and a key.
    await page.evaluate(([name, typed, key]) => {
      GPTScriptRuntime.createRuntime = () => ({ isChat: false, run: async () => { throw new TypeError(`Lost "${name}" and ${typed} with api_key=${key}`); } });
    }, [NAME, TYPED, KEY]);
    await page.locator('#code-tab').click(); await page.click('#run'); await status('Lost'); await page.locator('.fk-status-summary .fk-report-error').click();
    const dialog = page.getByRole('dialog', { name: 'Report a problem' }), shown = await dialog.locator('pre').textContent();
    assert.deepEqual(relay.requests, [], 'nothing is sent before Send');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await page.getByRole('dialog', { name: 'Report sent' }).waitFor();
    assert.equal(relay.reports.length, 1); const [{ text, headers }] = relay.reports, report = JSON.parse(text);
    assert.equal(text, shown); assert.equal(headers.authorization, undefined);
    for (const planted of PLANTED) assert.ok(!text.includes(planted), `${planted} is in the report`);
    const steps = report.steps.map(step => step.what);
    for (const step of ['opened a script', 'ran the script']) assert.ok(steps.includes(step), step);
    assert.equal(report.errors.length, 1);
    console.log(`Problem reports passed in ${engine}.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
