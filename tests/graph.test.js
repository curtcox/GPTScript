const test = require('node:test');
const assert = require('node:assert/strict');
const Parser = require('../src/gptscript-parser.js');
const Graph = require('../src/gptscript-graph.js');

test('renders deterministic escaped SVG graph with nodes and edges', () => {
  const src = [
    'Name: Main <Agent>',
    'Description: Uses "quotes" & tools',
    'Tools: helper, sys.read',
    'Context: ctx',
    'Chat: true',
    '',
    'Run the flow.',
    '---',
    'Name: ctx',
    '#!sys.echo',
    'Context text',
    '---',
    'Name: helper',
    'Param: x: Input',
    'Process ${x}',
  ].join('\n');
  const parsed = Parser.parseGPTScript(src);
  const first = Graph.renderToolGraph(parsed);
  const second = Graph.renderToolGraph(parsed);
  assert.equal(first.svg, second.svg);
  assert.equal(first.nodeCount, 4);
  assert.equal(first.edgeCount, 3);
  assert.ok(first.svg.startsWith('<svg '));
  assert.ok(first.svg.includes('Main &lt;Agent&gt;'));
  assert.ok(!first.svg.includes('<Agent>'));
  assert.ok(first.svg.includes('data-line="1"'));
  assert.ok(first.svg.includes('stroke-dasharray="5 4"'));
});

test('renders friendly empty state SVG when script is empty', () => {
  const parsed = Parser.parseGPTScript('');
  const result = Graph.renderToolGraph(parsed);
  assert.equal(result.nodeCount, 0);
  assert.ok(result.svg.includes('Write a GPTScript'));
});

test('Global Tools are checked and drawn like the other tools a script names', () => {
  const parsed = Parser.parseGPTScript('Global Tools: helper as h, missing, sys.read\nAsk.\n---\nName: helper\nHelp.');
  assert.deepEqual(parsed.diagnostics.map(({ severity, line, message }) => [severity, line, message]),
    [['error', 1, 'Tool "missing" is not defined in this script.']]);
  assert.deepEqual(Graph.buildGraphModel(parsed).edges.map(({ from, to, kind, label }) => [from, to, kind, label]), [
    ['local:0', 'local:1', 'global-tool', 'as h'],
    ['local:0', 'local:missing', 'global-tool', 'global'],
    ['local:0', 'sys:sys.read', 'global-tool', 'global'],
  ]);
});
