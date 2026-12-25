const test = require('node:test');
const assert = require('node:assert/strict');
const { ESLint } = require('eslint');

/* The rules of eslint.config.mjs on the code they are there to stop, most of it from the 2026-12-20 review. */
const eslint = new ESLint({ cwd: require('node:path').resolve(__dirname, '..') });
const rules = async (filePath, code) => [...new Set((await eslint.lintText(code, { filePath }))[0].messages.map(message => message.ruleId))];

test('text shown to people must not decide what happens', async () => {
  for (const code of [
    "if (/No LLM model|API key/i.test(event.message)) location.reload();",
    "if (event.message.includes('key')) location.reload();",
    "const text = document.title; if (text !== 'Loaded from HashBin.') location.reload();",
    "if (document.body.textContent === 'x') location.reload();",
    "if (document.body.firstChild?.textContent === 'x') location.reload();",
  ]) assert.deepEqual(await rules('src/x.js', code), ['local/no-text-control'], code);
  for (const code of ["if (location.hash === '#x') location.reload();", "document.title = 'Loaded from HashBin.';", "if (/x/.test(location.hash)) location.reload();"]) {
    assert.deepEqual(await rules('src/x.js', code), [], code);
  }
});

test('engines read only the engines below them', async () => {
  const bad = {
    'src/gptscript-parser.js': ['document.title;', 'globalThis.GPTScriptRuntime.x();', "require('./gptscript-runtime.js');", "require('./app.js');", 'OutputView.x();'],
    'src/gptscript-language.js': ['globalThis.GPTScriptParser.x();', "require('./gptscript-parser.js');"],
    'src/gptscript-runtime.js': ['globalThis.OutputView.x();', 'localStorage.clear();'],
  };
  for (const [file, lines] of Object.entries(bad)) for (const code of lines) {
    assert.ok((await rules(file, code)).some(rule => ['no-undef', 'no-restricted-syntax'].includes(rule)), `${file}: ${code}`);
  }
  for (const code of ["require('./gptscript-language.js');", 'globalThis.GPTScriptParser.x();', 'globalThis.GPTScriptRuntime = {};']) {
    assert.deepEqual(await rules('src/gptscript-runtime.js', code), [], code);
  }
});

test('only kit.mjs and kit-ai.mjs import the vendored kit', async () => {
  const code = "export * from '../vendor/fragment-kit-v0.12.1/src/index.js';";
  assert.deepEqual(await rules('src/x.mjs', code), ['no-restricted-imports']);
  assert.deepEqual(await rules('src/kit.mjs', code), []);
});

test('page modules are given callbacks and never import the app', async () => {
  assert.deepEqual(await rules('src/x.mjs', "export * from './app.js';"), ['no-restricted-imports']);
});

test('size, unnamed numbers and repeated text are limited', async () => {
  const branches = Array.from({ length: 16 }, (_, i) => `if (location.hash === 'a${i}') location.reload();`).join('\n');
  assert.deepEqual(await rules('src/x.js', `window.f = () => {\n${branches}\n};`), ['complexity']);
  assert.deepEqual(await rules('src/x.js', 'if (history.length > 64) location.reload();'), ['no-magic-numbers']);
  assert.deepEqual(await rules('src/x.js', "document.title = 'Something long';\n".repeat(4)), ['local/no-repeated-literal']);
});
