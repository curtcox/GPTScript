const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../fragment-kit.config.json');

const sources = (policy, name) => policy.split('; ').find(directive => directive.startsWith(name + ' ')).split(' ').slice(1);

test('a fork that configures other AI hosts frames those and no others', async () => {
  const { contentSecurityPolicy } = await import('../scripts/render-csp.mjs');
  const frames = deployments => sources(contentSecurityPolicy({ ...config, ai: deployments && { deployments } }, { sandbox: true }), 'frame-src');
  const own = { connection: 'host', host: 'https://ai.example.org/v1/' };
  assert.deepEqual(frames({ 'https://a.example.org/': own, 'https://b.example.org/': own, 'http://localhost/': { connection: 'direct' } }), ["'self'", 'https://ai.example.org']);
  assert.deepEqual(frames({ 'http://localhost/': { connection: 'direct' } }), ["'self'"]);
  assert.deepEqual(frames(undefined), ["'self'"]);
});

test('only the editor allows the sandbox script, and by a hash', async () => {
  const { contentSecurityPolicy } = await import('../scripts/render-csp.mjs');
  const hash = `'${config.sandboxBootstrapHash}'`;
  assert.ok(sources(contentSecurityPolicy(config, { sandbox: true }), 'script-src').includes(hash));
  assert.ok(!contentSecurityPolicy(config, { sandbox: false }).includes(hash));
  for (const bad of [undefined, "sha256-x' https://evil.example '"]) {
    assert.throws(() => contentSecurityPolicy({ ...config, sandboxBootstrapHash: bad }, { sandbox: true }), /sandboxBootstrapHash/);
  }
});

test('a page must have exactly one policy to replace', async () => {
  const { withPolicy } = await import('../scripts/render-csp.mjs');
  const meta = '<meta http-equiv="Content-Security-Policy" content="old">';
  assert.equal(withPolicy(meta, "default-src 'self'"), meta.replace('old', "default-src 'self'"));
  for (const html of ['<html>', meta + meta]) assert.throws(() => withPolicy(html, 'x'), /one Content-Security-Policy/);
});
