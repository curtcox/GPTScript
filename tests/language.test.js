const test = require('node:test');
const assert = require('node:assert/strict');
const Language = require('../src/gptscript-language.js');
const Parser = require('../src/gptscript-parser.js');
const Runtime = require('../src/gptscript-runtime.js');
const Workspace = require('../src/gptscript-workspace.js');

test('every directive spelling names one directive, and the parser stores its value there', () => {
  const values = { text: 'x', list: 'sys.read', boolean: 'true', number: '1', pairs: 'key: value' };
  const seen = new Set();
  for (const directive of Language.DIRECTIVES) {
    for (const spelling of [directive.label, ...(directive.aliases || [])]) {
      for (const variant of [spelling, spelling.toLowerCase(), spelling.replace(' ', ''), spelling.replace(' ', '-'), spelling.replace(' ', '_')]) {
        assert.equal(Language.findDirective(variant), directive, variant);
        const { entry } = Parser.parseGPTScript(`${variant}: ${values[directive.value]}\n\nBody`);
        assert.equal(entry.directiveLines[directive.field], 1, variant);
      }
      const key = spelling.toLowerCase().replace(' ', '');
      assert.ok(!seen.has(key), `"${spelling}" is listed twice`);
      seen.add(key);
    }
    assert.ok(Object.hasOwn(Language.directiveDefaults(), directive.field));
  }
  assert.equal(Language.findDirective('constructor'), undefined);
  assert.ok(Parser.parseGPTScript('Name: a\nConstructor: x\n\nHi').diagnostics.some(d => d.message.includes('Unrecognized directive')));
});

test('directive defaults are not shared between tools', () => {
  const { tools } = Parser.parseGPTScript('Name: a\nTools: b\nParam: p: P\n\nHi ${p}\n---\nName: b\nHi');
  assert.equal(tools[1].tools.length, 0);
  assert.deepEqual(tools[1].params, {});
});

test('editor patterns match every spelling of their directives and no others', () => {
  for (const value of new Set(Language.DIRECTIVES.map(directive => directive.value))) {
    const pattern = new RegExp(`^(?:${Language.directivePattern(value)})$`, 'i');
    for (const directive of Language.DIRECTIVES) {
      for (const spelling of [directive.label, ...(directive.aliases || [])]) assert.equal(pattern.test(spelling), directive.value === value, `${value}: ${spelling}`);
    }
  }
});

test('the browser runs exactly the sys tools the parser accepts without a warning', async () => {
  const workspace = Workspace.createWorkspace({ 'a.txt': 'A' }, { onPrompt: async () => 'ok', fetch: async () => ({ ok: true, text: async () => 'page' }) });
  for (const name of ['sys.read', 'sys.echo', 'sys.exec', 'sys.getenv', 'sys.unknown']) {
    const tool = Language.findSysTool(name.toUpperCase());
    const warned = Parser.parseGPTScript(`Tools: ${name}\n\nHi`).diagnostics.length > 0;
    assert.equal(warned, !tool?.run, name);
    if (!tool?.run) await assert.rejects(() => workspace.callSysTool(name, {}), /local GPTScript CLI/);
  }
  assert.equal(await workspace.callSysTool('sys.read', { path: 'a.txt' }), 'A');
  assert.equal(await workspace.callSysTool('sys.echo', { message: 'hi' }), 'hi');
});

test('a model is told every argument a sys tool declares', () => {
  const parsed = Parser.parseGPTScript('Tools: sys.write, sys.echo\n\nHi');
  const [write, echo] = Runtime.collectCallableTools(parsed, parsed.entry);
  assert.deepEqual(Object.keys(write.params), ['filename', 'content']);
  assert.deepEqual(echo.params, { text: 'Text to return.' });
});

test('completions offer every directive, shebang and browser sys tool once', () => {
  const offered = Language.completions();
  assert.equal(new Set(offered).size, offered.length);
  for (const text of ['Name: ', 'Share Context: ', 'JSON Response: true', 'Internal Prompt: false', '#!/usr/bin/env node', 'sys.stat']) assert.ok(offered.includes(text), text);
  assert.ok(!offered.includes('sys.exec'));
});
