const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

test('document adapter normalizes envelope, sanitizes files, and roundtrips #v1 URL state', async () => {
  const { type, urlState, config } = await import('../src/fragment-config.mjs');
  assert.equal(config.storagePrefix, 'gptscriptonline');
  assert.equal(type.type, 'gptscript');

  const simple = type.normalize({ src: 'Name: hi\nSay hi.' });
  assert.equal(type.isDefault(simple), true);
  const builtSimple = urlState.build(simple);
  assert.ok(new URL(builtSimple.href).hash.startsWith('#v1.'));
  const parsedSimple = urlState.parse(builtSimple.href);
  assert.equal(parsedSimple.kind, 'source');
  assert.equal(parsedSimple.doc.src, 'Name: hi\nSay hi.');

  const rich = type.normalize({
    src: 'Tools: sys.read\nRead notes.txt',
    gptscript: { input: 'summary', files: { 'notes.txt': 'Hello!' }, maxSteps: 8 },
  });
  assert.equal(type.isDefault(rich), false);
  const builtRich = urlState.build(rich);
  const parsedRich = urlState.parse(builtRich.href);
  assert.deepEqual(parsedRich.doc, rich);

  assert.throws(() => type.normalize({ src: 'hi', gptscript: { input: '', theme: 'x' } }), /Unknown settings: theme/);
  assert.throws(() => type.normalize({ src: 'hi', gptscript: { files: { '../evil.txt': 'x' } } }), /traverse/);
});

test('vendored Fragment Kit v0.12.1 HashBin SDK matches upstream SRI hash', () => {
  const sdkPath = path.resolve(__dirname, '../vendor/fragment-kit-v0.12.1/vendor/hashbin-sdk-v0.4.0.mjs');
  const bytes = fs.readFileSync(sdkPath);
  const sri = 'sha384-' + crypto.createHash('sha384').update(bytes).digest('base64');
  assert.equal(sri, 'sha384-zzmaXw5svWRp0YF//G5ytyeqEowixccM/hHVDth46FnGrIlPS7fPki5vbhv+bWCr');
});
