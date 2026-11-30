const test = require('node:test');
const assert = require('node:assert/strict');
const Parser = require('../src/gptscript-parser.js');

test('parses single-tool prompt script with params and directives', () => {
  const src = [
    '# Leading comment',
    'Name: greeter',
    'Description: Greets a topic clearly',
    'Param: topic: The subject to explain',
    'Temperature: 0.2',
    'Max Tokens: 512',
    'JSON Response: true',
    '',
    'Return valid JSON summarizing ${topic}.',
  ].join('\n');
  const parsed = Parser.parseGPTScript(src);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.tools.length, 1);
  assert.equal(parsed.entry.name, 'greeter');
  assert.equal(parsed.entry.temperature, 0.2);
  assert.equal(parsed.entry.maxTokens, 512);
  assert.equal(parsed.entry.jsonResponse, true);
  assert.deepEqual(parsed.entry.params, { topic: 'The subject to explain' });
  assert.equal(parsed.diagnostics.length, 0);
});

test('parses multi-tool script with --- separators, aliases, Context, and #! shebangs', () => {
  const src = [
    'Name: coordinator',
    'Tools: helper as myHelper, sys.read, calc',
    'Context: rules',
    'Chat: true',
    '',
    'Help the user.',
    '---',
    'Name: rules',
    '#!sys.echo',
    'Always be brief.',
    '---',
    'Name: helper',
    'Description: Summarizes text',
    'Param: text: Input text',
    'Summarize ${text}',
    '---',
    'Name: calc',
    'Description: Adds numbers',
    'Param: a: First number',
    'Param: b: Second number',
    '#!/usr/bin/env node',
    'console.log(Number(args.a) + Number(args.b));',
  ].join('\n');
  const parsed = Parser.parseGPTScript(src);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.tools.length, 4);
  assert.equal(parsed.entry.chat, true);
  assert.equal(parsed.entry.tools[0].target, 'helper');
  assert.equal(parsed.entry.tools[0].alias, 'myHelper');
  assert.equal(parsed.tools[1].kind, 'echo');
  assert.equal(parsed.tools[3].kind, 'js');
  assert.equal(parsed.diagnostics.length, 0);
});

test('reports errors for missing tools, duplicate names, invalid params, and context cycles', () => {
  const src = [
    'Name: a',
    'Tools: nonexistent',
    'Context: b',
    'Temperature: 9',
    'Param: badparam',
    '',
    'Hello ${missingParam}',
    '---',
    'Name: b',
    'Context: a',
    '---',
    'Name: a',
    'Duplicate!',
  ].join('\n');
  const parsed = Parser.parseGPTScript(src);
  assert.equal(parsed.ok, false);
  const messages = parsed.diagnostics.map(d => d.message);
  assert.ok(messages.some(m => m.includes('nonexistent')));
  assert.ok(messages.some(m => m.includes('Temperature')));
  assert.ok(messages.some(m => m.includes('Param directive')));
  assert.ok(messages.some(m => m.includes('Duplicate tool name')));
  assert.ok(messages.some(m => m.includes('Circular Context')));
  assert.ok(messages.some(m => m.includes('${missingParam}')));
});

test('flags unsupported CLI shebangs and CLI-only sys tools as warnings', () => {
  const src = [
    'Name: cli',
    'Tools: sys.exec, github.com/gptscript-ai/example',
    '#!/usr/bin/env bash',
    'echo hi',
  ].join('\n');
  const parsed = Parser.parseGPTScript(src);
  assert.equal(parsed.ok, true); // warnings only, not hard parse errors
  assert.equal(parsed.entry.kind, 'unsupported');
  assert.ok(parsed.diagnostics.some(d => d.message.includes('sys.exec')));
  assert.ok(parsed.diagnostics.some(d => d.message.includes('External tool')));
  assert.ok(parsed.diagnostics.some(d => d.message.includes('Shebang')));
});

test('parseInputArgs handles JSON, CLI flags, single-param plain text, and key:value lines', () => {
  assert.deepEqual(Parser.parseInputArgs('{"topic":"AI"}', ['topic']).args, { topic: 'AI' });
  assert.deepEqual(Parser.parseInputArgs('--topic "hello world" --count 3', ['topic', 'count']).args, { topic: 'hello world', count: '3' });
  assert.deepEqual(Parser.parseInputArgs('quantum computing', ['topic']).args, { topic: 'quantum computing' });
  assert.deepEqual(Parser.parseInputArgs('a: 10\nb: 20', ['a', 'b']).args, { a: '10', b: '20' });
  assert.match(Parser.formatCliCommand(Parser.parseGPTScript('Param: topic: T\nHi ${topic}'), 'cats'), /^gptscript script\.gpt --topic 'cats'$/);
});
