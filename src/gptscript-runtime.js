/* GPTScript browser runtime: structured tool-calling loop, Context/Share Tools resolution,
 * virtual workspace sys.* dispatch, opaque #!js runner hook, Chat: true sessions, and dry-run prompt assembly.
 * Pure JS, zero dependencies. Works in browsers (global GPTScriptRuntime) and Node (CommonJS). */
(() => {
  const Language = typeof module !== 'undefined' && module.exports ? require('./gptscript-language.js') : globalThis.GPTScriptLanguage;
  const Limits = typeof module !== 'undefined' && module.exports ? require('./gptscript-document.js') : globalThis.GPTScriptDocument;
  const Parser = typeof module !== 'undefined' && module.exports ? require('./gptscript-parser.js') : globalThis.GPTScriptParser;
  const Workspace = typeof module !== 'undefined' && module.exports ? require('./gptscript-workspace.js') : globalThis.GPTScriptWorkspace;

  function resolveToolRef(parsed, ref) {
    if (ref.kind === 'sys') {
      const spec = Language.findSysTool(ref.target);
      return {
        alias: ref.alias,
        kind: 'sys',
        target: ref.target.toLowerCase(),
        description: spec?.description || `Built-in tool ${ref.target}`,
        params: Object.fromEntries(Object.entries(spec?.params || {}).map(([name, { description }]) => [name, description])),
      };
    }
    if (ref.kind === 'local') {
      const target = parsed.byName?.get(ref.target.toLowerCase());
      if (target) {
        return {
          alias: ref.alias,
          kind: 'local',
          tool: target,
          target: target.name || target.displayName,
          description: target.description || `Calls local tool ${target.displayName}`,
          params: target.params || {},
        };
      }
      return { alias: ref.alias, kind: 'missing', target: ref.target, description: 'Undefined tool', params: {} };
    }
    return { alias: ref.alias, kind: 'external', target: ref.target, description: 'External CLI tool', params: {} };
  }

  function collectContextChain(parsed, tool, seen = new Set()) {
    const ordered = [];
    for (const ref of Language.relatedRefs(tool, 'context')) {
      const resolved = resolveToolRef(parsed, ref);
      if (resolved.kind !== 'local' || !resolved.tool) continue;
      if (seen.has(resolved.tool.index)) continue;
      seen.add(resolved.tool.index);
      ordered.push(...collectContextChain(parsed, resolved.tool, seen));
      ordered.push(resolved.tool);
    }
    return ordered;
  }

  function collectCallableTools(parsed, tool, inheritedShared = []) {
    const map = new Map();
    const addRefs = refs => {
      for (const ref of refs || []) {
        const resolved = resolveToolRef(parsed, ref);
        map.set(resolved.alias.toLowerCase(), resolved);
      }
    };
    addRefs(parsed.globalTools);
    addRefs(inheritedShared);
    addRefs(Language.relatedRefs(tool, 'callable'));
    // Also pull Share Tools from any Context tools attached to this tool
    for (const ctxTool of collectContextChain(parsed, tool)) {
      addRefs(Language.relatedRefs(ctxTool, 'shared'));
    }
    return [...map.values()];
  }

  function buildToolProtocolBlock(callableTools, jsonResponse) {
    const specs = callableTools.map(item => ({
      name: item.alias,
      description: item.description,
      parameters: item.params,
    }));
    const lines = [
      'You are executing a GPTScript tool with access to the following callable tools:',
      JSON.stringify(specs, null, 2),
      '',
      'To call one or more tools, respond ONLY with valid JSON in this exact structure:',
      '{"tool_calls":[{"id":"call_1","name":"<tool name>","arguments":{...}}]}',
      'Wait for tool results before producing your final answer.',
      'When you do not need to call any more tools, respond directly with your final answer' +
        (jsonResponse ? ' as strictly valid JSON.' : ' in plain text/Markdown (not wrapped in tool_calls).'),
    ];
    return lines.join('\n');
  }

  function extractToolCalls(text) {
    const raw = String(text ?? '').trim();
    if (!raw) return null;

    const candidates = [raw];
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) candidates.push(fenced[1].trim());
    const braceStart = raw.indexOf('{');
    const braceEnd = raw.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
      candidates.push(raw.slice(braceStart, braceEnd + 1).trim());
    }

    for (const candidate of candidates) {
      if (!candidate.startsWith('{') || !candidate.includes('tool_calls')) continue;
      try {
        const obj = JSON.parse(candidate);
        if (obj && Array.isArray(obj.tool_calls) && obj.tool_calls.length > 0) {
          const valid = obj.tool_calls.filter(c => c && typeof c.name === 'string' && c.name.trim());
          if (valid.length) {
            return valid.map((c, idx) => ({
              id: typeof c.id === 'string' && c.id ? c.id : `call_${idx + 1}`,
              name: c.name.trim(),
              arguments: c.arguments && typeof c.arguments === 'object' && !Array.isArray(c.arguments) ? c.arguments : {},
            }));
          }
        }
      } catch {
        // Not valid tool-call JSON
      }
    }
    return null;
  }

  function buildSystemPrompt(tool, contextOutputs, callableTools) {
    const sections = [];
    if (tool.internalPrompt !== false) {
      sections.push('Follow the GPTScript instructions accurately and concisely. Use available tools when needed rather than guessing.');
    }
    for (const ctx of contextOutputs) {
      if (ctx.output && ctx.output.trim()) {
        sections.push(`[Context from ${ctx.name}]\n${ctx.output.trim()}`);
      }
    }
    if (callableTools.length) {
      sections.push(buildToolProtocolBlock(callableTools, tool.jsonResponse));
    } else if (tool.jsonResponse) {
      sections.push('Respond strictly with valid JSON matching the instructions. Do not include markdown fences or commentary outside the JSON.');
    }
    return sections.join('\n\n');
  }

  function formatUserPrompt(tool, args, rawInput) {
    let body = Workspace.interpolateTemplate(tool.body || '', args);
    const hasInterpolations = Parser.extractInterpolations(tool.body || '').length > 0;
    const entries = Object.entries(args || {});
    if (entries.length && !hasInterpolations) {
      const argLines = entries.map(([k, v]) => `${k}: ${v}`).join('\n');
      body = body ? `${body}\n\nArguments:\n${argLines}` : argLines;
    } else if (!entries.length && rawInput && !hasInterpolations) {
      body = body ? `${body}\n\nInput:\n${rawInput}` : rawInput;
    }
    return body || 'Proceed.';
  }

  async function assembleDryRunPrompt(parsed, rawInput = '', initialFiles = {}) {
    if (!parsed || !parsed.entry) throw new Error('Script has no entry tool.');
    const entry = parsed.entry;
    const workspace = Workspace.createWorkspace(initialFiles);
    const { args, rawText } = Parser.parseInputArgs(rawInput, Object.keys(entry.params || {}));
    const contextOutputs = [];
    for (const ctxTool of collectContextChain(parsed, entry)) {
      if (ctxTool.kind === 'echo') {
        contextOutputs.push({ name: ctxTool.displayName, output: Workspace.interpolateTemplate(ctxTool.body, args) });
      } else {
        contextOutputs.push({ name: ctxTool.displayName, output: `[Dynamic context tool: ${ctxTool.displayName}]` });
      }
    }
    const callableTools = collectCallableTools(parsed, entry);
    const system = buildSystemPrompt(entry, contextOutputs, callableTools);
    const user = entry.kind === 'echo' ? Workspace.interpolateTemplate(entry.body, args) : formatUserPrompt(entry, args, rawText);
    const fileNames = Object.keys(workspace.snapshot());
    const sections = [];
    if (system) sections.push('=== SYSTEM ===\n' + system);
    sections.push('=== USER ===\n' + user);
    if (fileNames.length) sections.push('=== WORKSPACE FILES ===\n' + fileNames.join(', '));
    return {
      system,
      user,
      promptText: sections.join('\n\n'),
      callableTools: callableTools.map(t => t.alias),
    };
  }

  /* Running a script. `run` is what one script's run shares: the parsed script, its workspace, model and step count.
   * `call` is one use of a tool: { tool, args, rawInput, shared, messages, signal }, where shared holds the tools its
   * callers share with it, and messages is the conversation so far. */

  const DEFAULT_MAX_TOKENS = 1536;

  /** Marks a failure that the model settings can put right, such as a missing key or consent: its `needs` is 'model'. */
  const needsModel = error => Object.assign(error, { needs: 'model' });

  function throwIfStopped(signal) {
    if (signal?.aborted) throw signal.reason ?? new Error('Execution stopped.');
  }

  const RUNNERS = {
    echo(run, { tool, args }) {
      const output = Workspace.interpolateTemplate(tool.body, args);
      run.emit({ type: 'tool-output', tool: tool.displayName, kind: tool.kind, output });
      return output;
    },
    async js(run, { tool, args, signal }) {
      if (!run.runJsTool) throw new Error('Sandboxed JavaScript tool runner is unavailable.');
      run.emit({ type: 'tool-start', tool: tool.displayName, kind: tool.kind, args });
      const result = await run.runJsTool({ code: tool.body, args, files: run.workspace.snapshot(), signal });
      run.workspace.applyPatches(result.patches);
      run.emit({ type: 'tool-output', tool: tool.displayName, kind: tool.kind, output: result.output, stderr: result.stderr });
      return result.output || '';
    },
    unsupported(run, { tool }) {
      throw new Error(`Shebang "#!${tool.interpreter}" cannot execute in the browser sandbox. Download script.gpt and run it with the local GPTScript CLI.`);
    },
    prompt: runPrompt,
  };

  async function invokeTool(run, call) {
    throwIfStopped(call.signal);
    return RUNNERS[call.tool.kind](run, call);
  }

  /** What the tool's Context tools say, each run once in a script's run. */
  async function evaluateContext(run, { tool, args, signal }) {
    const outputs = [];
    for (const contextTool of collectContextChain(run.parsed, tool)) {
      throwIfStopped(signal);
      const { index, displayName: name } = contextTool;
      if (!run.contextCache.has(index)) {
        run.emit({ type: 'context-start', tool: name });
        const output = await invokeTool(run, { tool: contextTool, args, signal });
        run.contextCache.set(index, output);
        run.emit({ type: 'context-result', tool: name, output });
      }
      outputs.push({ name, output: run.contextCache.get(index) });
    }
    return outputs;
  }

  /** Talks with the model, running the tools it calls, until it answers without calling one. */
  async function runPrompt(run, { tool, args, rawInput = '', shared = [], messages = [], signal }) {
    if (typeof run.generate !== 'function') {
      throw needsModel(new Error('No LLM model is connected. Open AI Settings to connect a provider or browser model, or use Copy Prompt.'));
    }
    const contextOutputs = await evaluateContext(run, { tool, args, signal });
    const callableTools = collectCallableTools(run.parsed, tool, shared);
    if (!messages.length) {
      const system = buildSystemPrompt(tool, contextOutputs, callableTools);
      if (system) messages.push({ role: 'system', content: system });
      messages.push({ role: 'user', content: formatUserPrompt(tool, args, rawInput) });
    }

    const shownModel = chooseModel(run, tool);
    const nowShared = [...shared, ...Language.relatedRefs(tool, 'shared')];
    while (true) {
      const text = await askModel(run, { tool, messages, signal, shownModel });
      messages.push({ role: 'assistant', content: text });
      const calls = callableTools.length ? extractToolCalls(text) : null;
      if (!calls) {
        if (tool.jsonResponse && !isStrictJson(text)) run.emit({ type: 'note', text: 'Warning: JSON Response is true, but the model output was not strict JSON.' });
        return text;
      }
      messages.push({ role: 'user', content: await answerCalls(run, calls, { parent: tool.displayName, callableTools, shared: nowShared, signal }) });
    }
  }

  /** The model that will answer: the connected one, whatever the script asks for. Notes when they differ. */
  function chooseModel(run, tool) {
    const declared = tool.modelName || run.parsed.globalModelName;
    if (declared && run.model && declared !== run.model) {
      run.emit({ type: 'note', text: `Script specifies "${declared}"; running with connected model "${run.model}".` });
    }
    return run.model || declared;
  }

  function isStrictJson(text) {
    try {
      JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim());
      return true;
    } catch {
      return false;
    }
  }

  /** Sends the conversation to the model, as one step, and returns its reply. */
  async function askModel(run, { tool, messages, signal, shownModel }) {
    throwIfStopped(signal);
    run.steps += 1;
    if (run.steps > run.maxSteps) {
      throw new Error(`Stopped after reaching the max steps limit (${run.maxSteps}). Increase Max steps if this workflow needs more tool calls.`);
    }
    const step = { tool: tool.displayName, step: run.steps };
    run.emit({ type: 'llm-start', ...step, model: shownModel });
    let streamed = '';
    const request = {
      model: run.model || undefined,
      messages: messages.map(({ role, content }) => ({ role, content })),
      maxTokens: tool.maxTokens || DEFAULT_MAX_TOKENS,
      temperature: tool.temperature ?? undefined,
      signal,
      onText: chunk => {
        streamed += chunk;
        run.emit({ type: 'llm-delta', ...step, chunk, text: streamed });
      },
    };
    let response;
    try {
      response = await run.generate(request);
    } catch (error) {
      throw needsModel(error);
    }
    const text = typeof response?.text === 'string' ? response.text : streamed;
    run.emit({ type: 'llm-end', ...step, text, usage: response?.usage || null, cost: response?.cost ?? null });
    return text;
  }

  /** Runs the tools a model called, and returns the message that tells it their results. A tool's failure is one. */
  async function answerCalls(run, calls, { parent, callableTools, shared, signal }) {
    const results = [];
    for (const { id, name, arguments: args } of calls) {
      throwIfStopped(signal);
      run.emit({ type: 'tool-call', parent, id, name, arguments: args });
      let output;
      let ok = true;
      try {
        output = String(await callTool(run, { name, args, callableTools, shared, signal }) ?? '');
      } catch (err) {
        if (signal?.aborted) throw err;
        ok = false;
        output = `ERROR: ${err.message}`;
      }
      run.emit({ type: 'tool-result', parent, id, name, output, failed: !ok });
      results.push({ id, name, ok, output });
    }
    return `Tool results:\n${JSON.stringify(results, null, 2)}\nContinue and either call another tool or provide your final answer.`;
  }

  function callTool(run, { name, args, callableTools, shared, signal }) {
    const found = callableTools.find(item => item.alias.toLowerCase() === name.toLowerCase());
    if (!found) throw new Error(`Unknown tool "${name}". Available tools: ${callableTools.map(item => item.alias).join(', ')}`);
    if (found.kind === 'sys') return run.workspace.callSysTool(found.target, args, { signal });
    if (found.kind === 'local') return invokeTool(run, { tool: found.tool, args, shared, signal });
    if (found.kind === 'external') throw new Error(`External tool "${found.target}" requires the local GPTScript CLI.`);
    throw new Error(`Tool "${found.target}" is not defined in this script.`);
  }

  function createRuntime({ parsed, input = '', files = {}, maxSteps = Limits.MAX_STEPS.default, generate, model = '', runJsTool, onEvent, onPrompt, fetch: fetchImpl, now } = {}) {
    if (!parsed?.entry) throw new Error('Cannot run an empty or invalid GPTScript.');
    const { entry } = parsed;
    const emit = event => onEvent?.(event);
    const workspace = Workspace.createWorkspace(files, { fetch: fetchImpl, now, onPrompt, onChange: change => emit({ type: 'file-change', ...change }) });
    const run = { parsed, workspace, maxSteps, generate, model, runJsTool, emit, contextCache: new Map(), steps: 0 };
    const { args, rawText: rawInput } = Parser.parseInputArgs(input, Object.keys(entry.params));
    const isChat = Boolean(entry.chat);
    const chatMessages = [];

    async function runEntry(signal) {
      const output = await invokeTool(run, { tool: entry, args, rawInput, messages: isChat ? chatMessages : [], signal });
      const result = { output, files: workspace.snapshot(), steps: run.steps };
      emit({ type: 'run-done', ...result });
      return result;
    }

    return {
      workspace,
      isChat,
      async run(signal) {
        emit({ type: 'run-start', entry: entry.displayName, isChat });
        return runEntry(signal);
      },
      async sendChat(userText, signal) {
        if (!isChat) throw new Error('Current script does not have Chat: true.');
        const clean = String(userText ?? '').trim();
        if (!clean) throw new Error('Enter a message to send.');
        emit({ type: 'chat-user', text: clean });
        chatMessages.push({ role: 'user', content: clean });
        return runEntry(signal);
      },
    };
  }

  const GPTScriptRuntime = {
    resolveToolRef,
    collectContextChain,
    collectCallableTools,
    extractToolCalls,
    assembleDryRunPrompt,
    createRuntime,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptRuntime;
  else globalThis.GPTScriptRuntime = GPTScriptRuntime;
})();
