const test = require('node:test');
const assert = require('node:assert/strict');
const Workspace = require('../src/gptscript-workspace.js');

test('virtual workspace supports read, write, ls, find, stat, remove and blocks path traversal', async () => {
  const changes = [];
  const ws = Workspace.createWorkspace({ 'notes.txt': 'hello\nworld', 'docs/a.md': '# Title' }, {
    onChange: change => changes.push(change),
    now: () => new Date('2026-01-02T03:04:05.000Z'),
  });

  assert.equal(await ws.callSysTool('sys.read', { filename: 'notes.txt' }), 'hello\nworld');
  assert.equal(await ws.callSysTool('sys.ls', {}), 'docs/a.md\nnotes.txt');
  assert.equal(await ws.callSysTool('sys.find', { pattern: '*.md' }), 'docs/a.md');
  assert.equal(await ws.callSysTool('sys.time.now', {}), '2026-01-02T03:04:05.000Z');

  await ws.callSysTool('sys.write', { filename: 'out.txt', content: 'done' });
  assert.equal(await ws.callSysTool('sys.read', { filename: 'out.txt' }), 'done');
  assert.equal(JSON.parse(await ws.callSysTool('sys.stat', { filename: 'out.txt' })).bytes, 4);

  await ws.callSysTool('sys.remove', { filename: 'out.txt' });
  assert.equal(changes.length, 2);
  await assert.rejects(() => ws.callSysTool('sys.read', { filename: '../secret.txt' }), /traverse/);
  await assert.rejects(() => ws.callSysTool('sys.exec', { command: 'ls' }), /local GPTScript CLI/);
});

test('sys.http.html2text strips scripts and styles safely and rejects non-https URLs', async () => {
  const ws = Workspace.createWorkspace({}, {
    fetch: async () => ({
      ok: true,
      headers: { get: () => 'text/html' },
      text: async () => '<html><head><style>body{color:red}</style></head><body><h1>Hello</h1><script>alert(1)</script><p>Safe &amp; clean</p></body></html>',
    }),
  });
  const text = await ws.callSysTool('sys.http.html2text', { url: 'https://example.org/page' });
  assert.equal(text, 'Hello\n\nSafe & clean');
  await assert.rejects(() => ws.callSysTool('sys.http.html2text', { url: 'file:///etc/passwd' }), /only allows https/);
});

test('sys.prompt consumes promptLines first and delegates to onPrompt callback', async () => {
  const ws = Workspace.createWorkspace({}, {
    promptLines: ['Ada'],
    onPrompt: async ({ message }) => `reply:${message}`,
  });
  assert.equal(await ws.callSysTool('sys.prompt', { message: 'Name?' }), 'Ada');
  assert.equal(await ws.callSysTool('sys.prompt', { message: 'Next?' }), 'reply:Next?');
});

test('one path rule serves shared documents and the workspace', async () => {
  const { sanitizePath, MAX_FILES, MAX_STEPS } = require('../src/gptscript-document.js');
  const { type, sampleDocument } = await import('../src/fragment-config.mjs');
  for (const path of ['./a.txt', '/a.txt', 'a.txt/', '\\a.txt']) {
    assert.equal(sanitizePath(path), 'a.txt');
    assert.deepEqual(type.normalize({ src: '', gptscript: { files: { [path]: 'x' } } }).gptscript.files, { 'a.txt': 'x' });
    assert.deepEqual(Workspace.createWorkspace({ [path]: 'x' }).snapshot(), { 'a.txt': 'x' });
  }
  for (const path of ['', '..', 'a/../b', 'a//b', 'x'.repeat(201), 'a\0']) assert.throws(() => sanitizePath(path));

  const files = Object.fromEntries(Array.from({ length: MAX_FILES }, (_, i) => [`f${i}`, '']));
  assert.throws(() => type.normalize({ src: '', gptscript: { files: { ...files, extra: '' } } }), /maximum 64/);
  assert.throws(() => Workspace.createWorkspace(files).write('extra', ''), /maximum of 64/);
  const steps = maxSteps => type.normalize({ src: '', gptscript: { maxSteps } }).gptscript.maxSteps;
  assert.deepEqual([steps(undefined), steps(0), steps('7.6'), steps(999)], [MAX_STEPS.default, MAX_STEPS.min, 8, MAX_STEPS.max]);
  assert.equal(type.isDefault(sampleDocument({ src: 'Hi' })), true);
});
