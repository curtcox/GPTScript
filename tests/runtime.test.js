const test = require('node:test');
const assert = require('node:assert/strict');
const Parser = require('../src/gptscript-parser.js');
const Runtime = require('../src/gptscript-runtime.js');

test('executes multi-tool structured loop with Context, Share Tools, sys.write, and #!js tool', async () => {
  const src = [
    'Name: orchestrator',
    'Context: ctx',
    'Tools: multiply',
    'Param: number: Base number',
    '',
    'Multiply ${number} by 6 and write the result to answer.txt.',
    '---',
    'Name: ctx',
    'Share Tools: sys.write',
    '#!sys.echo',
    'Always persist answers to answer.txt.',
    '---',
    'Name: multiply',
    'Description: Multiplies a and b',
    'Param: a: First number',
    'Param: b: Second number',
    '#!/usr/bin/env node',
    'console.log(Number(args.a) * Number(args.b));',
  ].join('\n');

  const parsed = Parser.parseGPTScript(src);
  const events = [];
  let turn = 0;

  const runtime = Runtime.createRuntime({
    parsed,
    input: '7',
    files: { 'seed.txt': 'ok' },
    model: 'openai:mock',
    onEvent: e => events.push(e),
    runJsTool: async ({ args }) => ({ output: String(Number(args.a) * Number(args.b)), stderr: '', patches: [] }),
    generate: async ({ messages, onText }) => {
      turn++;
      if (turn === 1) {
        assert.ok(messages[0].content.includes('Always persist answers to answer.txt.'));
        assert.ok(messages[0].content.includes('sys.write'));
        return { text: '{"tool_calls":[{"id":"c1","name":"multiply","arguments":{"a":"7","b":"6"}}]}' };
      }
      if (turn === 2) {
        assert.ok(messages[messages.length - 1].content.includes('"output": "42"'));
        return { text: '```json\n{"tool_calls":[{"id":"c2","name":"sys.write","arguments":{"filename":"answer.txt","content":"42"}}]}\n```' };
      }
      onText?.('The answer is 42.');
      return { text: 'The answer is 42.' };
    },
  });

  const result = await runtime.run();
  assert.equal(result.output, 'The answer is 42.');
  assert.equal(result.files['answer.txt'], '42');
  assert.equal(result.files['seed.txt'], 'ok');
  assert.equal(result.steps, 3);
  assert.ok(events.some(e => e.type === 'context-result' && e.tool === 'ctx'));
  assert.ok(events.some(e => e.type === 'tool-call' && e.name === 'multiply'));
  assert.ok(events.some(e => e.type === 'file-change' && e.path === 'answer.txt'));
});

test('supports Chat: true multi-turn sessions preserving conversation history', async () => {
  const parsed = Parser.parseGPTScript('Name: tutor\nChat: true\n\nGreet the learner.');
  const seenTurns = [];
  const runtime = Runtime.createRuntime({
    parsed,
    generate: async ({ messages }) => {
      seenTurns.push(messages.length);
      const lastUser = messages.filter(m => m.role === 'user').pop().content;
      return { text: `Echo: ${lastUser}` };
    },
  });

  const first = await runtime.run();
  assert.match(first.output, /Greet the learner/);
  const second = await runtime.sendChat('What is 2+2?');
  assert.equal(second.output, 'Echo: What is 2+2?');
  assert.ok(seenTurns[1] > seenTurns[0]);
});

test('enforces maxSteps limit and runs #!sys.echo entry tools without an LLM', async () => {
  const echoParsed = Parser.parseGPTScript('Param: who: Name\n#!sys.echo\nHello, ${who}!');
  const echoResult = await Runtime.createRuntime({ parsed: echoParsed, input: 'World' }).run();
  assert.equal(echoResult.output, 'Hello, World!');

  const loopParsed = Parser.parseGPTScript('Name: loop\nTools: sys.time.now\nKeep checking time.');
  const runtime = Runtime.createRuntime({
    parsed: loopParsed,
    maxSteps: 2,
    generate: async () => ({ text: '{"tool_calls":[{"id":"c1","name":"sys.time.now","arguments":{}}]}' }),
  });
  await assert.rejects(() => runtime.run(), /max steps limit \(2\)/);
});

test('assembleDryRunPrompt builds a copyable prompt with echo contexts and tool list', async () => {
  const parsed = Parser.parseGPTScript('Context: c\nTools: sys.read\nParam: q: Query\nAnswer ${q}\n---\nName: c\n#!sys.echo\nBe exact.');
  const dry = await Runtime.assembleDryRunPrompt(parsed, 'hello', { 'a.txt': '1' });
  assert.ok(dry.promptText.includes('Be exact.'));
  assert.ok(dry.promptText.includes('Answer hello'));
  assert.ok(dry.promptText.includes('a.txt'));
  assert.deepEqual(dry.callableTools, ['sys.read']);
});

test('marks failures the model settings can put right, and no others', async () => {
  const prompt = Parser.parseGPTScript('Say hi.');
  await assert.rejects(() => Runtime.createRuntime({ parsed: prompt }).run(), { needs: 'model' });
  const refused = new Error('Any wording');
  for (const generate of [async () => { throw refused; }, () => { throw refused; }]) {
    await assert.rejects(() => Runtime.createRuntime({ parsed: prompt, generate }).run(), error => error === refused && error.needs === 'model');
  }
  const loop = Parser.parseGPTScript('Tools: sys.time.now\nLoop.');
  const generate = async () => ({ text: '{"tool_calls":[{"name":"sys.time.now"}]}' });
  await assert.rejects(() => Runtime.createRuntime({ parsed: loop, maxSteps: 1, generate }).run(), error => error.needs === undefined);
});
