const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Language = require('../src/gptscript-language.js');

/* GPTScript's vocabulary is defined in src/gptscript-language.js and a document's limits in src/gptscript-document.js.
 * These patterns are what a second definition looks like. Reading tool.tools or explaining sys.prompt is not one. */
const root = path.resolve(__dirname, '..');
const HOMES = ['src/gptscript-language.js', 'src/gptscript-document.js'];
const GENERATED = ['src/examples.js'];

// Spellings of two words or more. One word, such as name or type, means too many other things.
const spellings = new Set(Language.DIRECTIVES
  .flatMap(({ field, label, aliases = [], relation }) => [label, field.replace(/[A-Z]/g, ' $&'), ...aliases, relation?.kind ?? ''])
  .filter(text => /[\s-]/.test(text))
  .map(text => text.toLowerCase().replace(/[^a-z]/g, '')));

const literals = line => [...line.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map(match => match[1] ?? match[2]);
// Each alternative of a pattern, without its \s* and punctuation, or a completion's text before the colon.
const words = text => text.split('|').map(part => part.split(':')[0].replace(/\\+[a-z]/g, '').replace(/[^a-z]/gi, '').toLowerCase());

const RULES = {
  'names a directive': line => literals(line).some(text => words(text).some(word => spellings.has(word))),
  'names a sys tool': line => literals(line).some(text => Language.findSysTool(text.trim())),
  'has its own pattern for parameter names': line => line.includes('[A-Za-z_][A-Za-z0-9_-]*'),
  'sets a step limit': line => /max_?steps["']?\s*[:=]\s*\d/i.test(line) || (/max-steps/.test(line) && /\b(?:min|max|value)="\d/.test(line)),
  'sets a file limit': line => /max_?files?\w*\s*[:=]\s*\d/i.test(line) || /\b(?:entries|files|names)\.(?:length|size)\s*[<>]=?\s*\d{2}/.test(line),
  'has its own path rule': line => literals(line).includes('..'),
};

const findings = (source, name) => source.split('\n').flatMap((line, index) =>
  Object.entries(RULES).filter(([, matches]) => matches(line)).map(([rule]) => `${name}:${index + 1} ${rule}: ${line.trim()}`));

test('the language and the document limits are defined once', () => {
  const inFolder = (folder, pattern) => fs.readdirSync(path.join(root, folder)).filter(name => pattern.test(name)).map(name => `${folder}/${name}`);
  const files = [...inFolder('src', /\.m?js$/), ...inFolder('scripts', /\.mjs$/), 'ace/mode-gptscript.js', 'gallery.config.mjs', 'index.html']
    .filter(name => !HOMES.includes(name) && !GENERATED.includes(name));
  assert.ok(files.length > 20);
  const found = files.flatMap(name => findings(fs.readFileSync(path.join(root, name), 'utf8'), name));
  assert.deepEqual(found, [], `Read these from ${HOMES.join(' or ')} instead:\n${found.join('\n')}`);
});

test('a second definition is noticed', () => {
  for (const [rule, line] of [
    ['names a directive', "    sharetools: 'shareTools',"],
    ['names a directive', "        [tool.shareContext, 'share-context'],"],
    ['names a directive', "      'JSON Response: true', 'Chat: true',"],
    ['names a directive', "regex: '^((?:temperature|max\\\\s*tokens))(\\\\s*:\\\\s*)$'"],
    ['names a sys tool', "    'sys.read', 'sys.write',"],
    ['names a sys tool', "if (lower === 'sys.time.now') return now();"],
    ['has its own pattern for parameter names', 'text.matchAll(/\\$\\{([A-Za-z_][A-Za-z0-9_-]*)\\}/g)'],
    ['sets a step limit', 'export const DEFAULT_MAX_STEPS = 12;'],
    ['sets a step limit', '      gptscript: { input, files, maxSteps: 12 },'],
    ['sets a step limit', '<input id="max-steps" type="number" min="1" max="50" value="12">'],
    ['sets a file limit', '  const MAX_FILES = 64;'],
    ['sets a file limit', "  if (entries.length > 64) throw new Error('Too many');"],
    ['has its own path rule', "parts.some(p => !p || p === '.' || p === '..')"],
  ]) assert.deepEqual(findings(line, 'x').map(text => text.split(' ').slice(1).join(' ').split(':')[0]), [rule], line);
});
