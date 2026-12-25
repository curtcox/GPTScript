import js from '@eslint/js';
import globals from 'globals';

/* Lint rules, chosen in todo/review-tooling.md. Nothing is suppressed: fix the code. */

const DISPLAY_TEXT = /^(?:textContent|innerText|innerHTML|message)$/;
const isDisplayText = node => node?.type === 'ChainExpression' ? isDisplayText(node.expression)
  : node?.type === 'MemberExpression' && !node.computed && DISPLAY_TEXT.test(node.property.name);
const isSentence = node => node?.type === 'Literal' && typeof node.value === 'string' && /\w\s+\w/.test(node.value);

const local = {
  rules: {
    'no-text-control': {
      meta: { type: 'problem', schema: [], messages: { text: 'Text shown to people must not decide what happens. Use a code, a flag or a returned result.' } },
      create(context) {
        const report = node => context.report({ node, messageId: 'text' });
        return {
          BinaryExpression(node) {
            const sides = [node.left, node.right];
            if (/^[!=]==?$/.test(node.operator) && (sides.some(isDisplayText) || sides.some(isSentence))) report(node);
          },
          SwitchStatement(node) { if (isDisplayText(node.discriminant)) report(node); },
          CallExpression(node) {
            const { callee } = node;
            if (callee.type !== 'MemberExpression') return;
            const method = callee.property.name;
            if (/^(?:test|exec)$/.test(method) && isDisplayText(node.arguments[0])) report(node);
            if (/^(?:includes|startsWith|endsWith|match|search|indexOf)$/.test(method) && isDisplayText(callee.object)) report(node);
          },
        };
      },
    },
    'no-repeated-literal': {
      meta: { type: 'suggestion', schema: [], messages: { repeated: '"{{text}}" is written {{count}} times in this file. Name it once.' } },
      create(context) {
        const seen = new Map();
        return {
          Literal(node) {
            if (typeof node.value !== 'string' || node.value.length < 10 || /^(?:Import|Export)/.test(node.parent.type)) return;
            seen.set(node.value, [...(seen.get(node.value) ?? []), node]);
          },
          'Program:exit'() {
            for (const [text, nodes] of seen) {
              if (nodes.length > 3) context.report({ node: nodes[0], messageId: 'repeated', data: { text, count: nodes.length } });
            }
          },
        };
      },
    },
  },
};

/* The engines: what each may read. They know nothing of the page, the app or each other beyond this, so they also run in
 * Node and in the tool worker. Anything else they name is undefined, or not an allowed global or require. */
const ENGINES = {
  language: [],
  document: [],
  parser: ['Language'],
  graph: ['Language'],
  workspace: ['Language', 'Document'],
  runtime: ['Language', 'Document', 'Parser', 'Workspace'],
  sandbox: [],
};
const ENGINE_GLOBALS = ['URL', 'TextEncoder', 'fetch', 'setTimeout', 'clearTimeout', 'globalThis', 'module', 'require'];

const engine = ([name, modules]) => {
  const own = name[0].toUpperCase() + name.slice(1);
  const readable = [own, ...modules];
  const message = `The ${name} engine may read only ${modules.join(', ') || 'no other module'}. See ENGINES in eslint.config.mjs.`;
  return {
    files: [`src/gptscript-${name}.js`],
    languageOptions: { sourceType: 'script', globals: Object.fromEntries(ENGINE_GLOBALS.map(global => [global, 'readonly'])) },
    rules: {
      'no-restricted-syntax': ['error',
        { selector: `MemberExpression[object.name="globalThis"]:not([property.name=/^GPTScript(?:${readable.join('|')})$/])`, message },
        { selector: `CallExpression[callee.name="require"]:not([arguments.0.value=/^\\.\\u002Fgptscript-(?:${modules.map(m => m.toLowerCase()).join('|') || 'none'})\\.js$/])`, message },
      ],
    },
  };
};

export default [
  { ignores: ['vendor/', 'ace/', 'svg-pan-zoom.min.js', 'offline-assets.js', 'service-worker.js', 'src/examples.js', 'test-results/'] },
  js.configs.recommended,
  {
    files: ['src/**/*.{js,mjs}'],
    plugins: { local },
    rules: {
      'local/no-text-control': 'error',
      'local/no-repeated-literal': 'error',
      complexity: ['error', 15],
      'max-depth': ['error', 4],
      'max-lines': ['error', 400],
      'max-lines-per-function': ['error', 100],
      'max-params': ['error', 4],
      'no-magic-numbers': ['error', { ignore: [-1, 0, 1, 2, 10, 100, 1000, 1024], ignoreDefaultValues: true }],
      'no-restricted-imports': ['error', { patterns: [{ group: ['**/vendor/**'], message: 'Import Fragment Kit from kit.mjs or kit-ai.mjs.' }, { group: ['**/app.js'], message: 'app.js connects the modules; give the module a callback instead.' }] }],
    },
  },
  {
    // Page scripts: classic ones share globals, modules import.
    files: ['src/**/*.{js,mjs}'],
    ignores: ['src/gptscript-*.js'],
    languageOptions: { globals: {
      ...globals.browser, ace: 'readonly', module: 'readonly', OutputView: 'readonly',
      ...Object.fromEntries(['Document', 'Examples', 'Export', 'Language', 'Parser', 'Runtime', 'Sandbox'].map(name => [`GPTScript${name}`, 'readonly'])),
    } },
  },
  { files: ['src/export.js', 'src/output-view.js', 'src/offline-extras.js'], languageOptions: { sourceType: 'script' } },
  { files: ['src/kit.mjs', 'src/kit-ai.mjs'], rules: { 'no-restricted-imports': 'off' } },
  { files: ['src/gptscript-js-worker.js'], languageOptions: { sourceType: 'script', globals: globals.worker } },
  ...Object.entries(ENGINES).map(engine),
  { files: ['scripts/*.mjs', '*.mjs'], languageOptions: { globals: { ...globals.node, GPTScriptOnline: 'readonly' } } },
  { files: ['tests/**/*.{js,cjs}'], languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser, GPTScriptOnline: 'readonly', GPTScriptRuntime: 'writable' } } },
  { rules: { 'no-empty': ['error', { allowEmptyCatch: true }], 'no-control-regex': 'off', 'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none', argsIgnorePattern: '^_' }] } },
];
