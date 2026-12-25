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

  async function evaluateContextTools({ parsed, tool, args, workspace, cache, runTool, onEvent, signal }) {
    const chain = collectContextChain(parsed, tool);
    const outputs = [];
    for (const ctxTool of chain) {
      if (signal?.aborted) throw signal.reason ?? new Error('Execution stopped.');
      if (cache.has(ctxTool.index)) {
        outputs.push({ name: ctxTool.displayName, output: cache.get(ctxTool.index) });
        continue;
      }
      onEvent?.({ type: 'context-start', tool: ctxTool.displayName });
      const output = await runTool(ctxTool, args, '', []);
      cache.set(ctxTool.index, output);
      onEvent?.({ type: 'context-result', tool: ctxTool.displayName, output });
      outputs.push({ name: ctxTool.displayName, output });
    }
    return outputs;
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

  /** Marks a failure that the model settings can put right, such as a missing key or consent: its `needs` is 'model'. */
  const needsModel = error => Object.assign(error, { needs: 'model' });

  function createRuntime({ parsed, input = '', files = {}, maxSteps = Limits.MAX_STEPS.default, generate, model = '', runJsTool, onEvent, onPrompt, fetch: fetchImpl, now } = {}) {
    if (!parsed || !parsed.entry) throw new Error('Cannot run an empty or invalid GPTScript.');
    const workspace = Workspace.createWorkspace(files, {
      fetch: fetchImpl,
      now,
      onPrompt,
      onChange: change => onEvent?.({ type: 'file-change', ...change }),
    });
    const contextCache = new Map();
    const { args: entryArgs, rawText: entryRaw } = Parser.parseInputArgs(input, Object.keys(parsed.entry.params || {}));
    let totalSteps = 0;
    const askModel = async request => generate(request);

    async function invokeTool(tool, args, rawInput, inheritedShared, signal, chatMessages = null) {
      if (signal?.aborted) throw signal.reason ?? new Error('Execution stopped.');

      if (tool.kind === 'echo') {
        const output = Workspace.interpolateTemplate(tool.body, args);
        onEvent?.({ type: 'tool-output', tool: tool.displayName, kind: 'echo', output });
        return output;
      }

      if (tool.kind === 'js') {
        if (!runJsTool) throw new Error('Sandboxed JavaScript tool runner is unavailable.');
        onEvent?.({ type: 'tool-start', tool: tool.displayName, kind: 'js', args });
        const result = await runJsTool({ code: tool.body, args, files: workspace.snapshot(), signal });
        if (result.patches?.length) workspace.applyPatches(result.patches);
        onEvent?.({ type: 'tool-output', tool: tool.displayName, kind: 'js', output: result.output, stderr: result.stderr });
        return result.output || '';
      }

      if (tool.kind === 'unsupported') {
        throw new Error(`Shebang "#!${tool.interpreter}" cannot execute in the browser sandbox. Download script.gpt and run it with the local GPTScript CLI.`);
      }

      if (typeof generate !== 'function') {
        throw needsModel(new Error('No LLM model is connected. Open AI Settings to connect a provider or browser model, or use Copy Prompt.'));
      }

      const contextOutputs = await evaluateContextTools({
        parsed,
        tool,
        args,
        workspace,
        cache: contextCache,
        runTool: (t, a, r, s) => invokeTool(t, a, r, s, signal),
        onEvent,
        signal,
      });

      const callableTools = collectCallableTools(parsed, tool, inheritedShared);
      const callableMap = new Map(callableTools.map(item => [item.alias.toLowerCase(), item]));
      const systemPrompt = buildSystemPrompt(tool, contextOutputs, callableTools);

      const messages = chatMessages ? chatMessages : [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        { role: 'user', content: formatUserPrompt(tool, args, rawInput) },
      ];
      if (chatMessages && chatMessages.length === 0) {
        if (systemPrompt) chatMessages.push({ role: 'system', content: systemPrompt });
        chatMessages.push({ role: 'user', content: formatUserPrompt(tool, args, rawInput) });
      }

      const declaredModel = tool.modelName || parsed.globalModelName || '';
      if (declaredModel && model && declaredModel !== model) {
        onEvent?.({ type: 'note', text: `Script specifies "${declaredModel}"; running with connected model "${model}".` });
      }

      const nextShared = [...(inheritedShared || []), ...Language.relatedRefs(tool, 'shared')];

      while (true) {
        if (signal?.aborted) throw signal.reason ?? new Error('Execution stopped.');
        totalSteps += 1;
        if (totalSteps > maxSteps) {
          throw new Error(`Stopped after reaching the max steps limit (${maxSteps}). Increase Max steps if this workflow needs more tool calls.`);
        }

        onEvent?.({ type: 'llm-start', tool: tool.displayName, step: totalSteps, model: model || declaredModel });
        let streamed = '';
        const response = await askModel({
          model: model || undefined,
          messages: messages.map(m => ({ role: m.role, content: m.content })),
          maxTokens: tool.maxTokens || 1536,
          temperature: tool.temperature ?? undefined,
          signal,
          onText: chunk => {
            streamed += chunk;
            onEvent?.({ type: 'llm-delta', tool: tool.displayName, step: totalSteps, chunk, text: streamed });
          },
        }).catch(error => { throw needsModel(error); });
        const text = typeof response?.text === 'string' ? response.text : streamed;
        onEvent?.({
          type: 'llm-end',
          tool: tool.displayName,
          step: totalSteps,
          text,
          usage: response?.usage || null,
          cost: response?.cost ?? null,
        });

        messages.push({ role: 'assistant', content: text });

        const calls = callableTools.length ? extractToolCalls(text) : null;
        if (!calls) {
          if (tool.jsonResponse) {
            try { JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim()); }
            catch { onEvent?.({ type: 'note', text: 'Warning: JSON Response is true, but the model output was not strict JSON.' }); }
          }
          return text;
        }

        const resultBlocks = [];
        for (const call of calls) {
          if (signal?.aborted) throw signal.reason ?? new Error('Execution stopped.');
          const target = callableMap.get(call.name.toLowerCase());
          onEvent?.({ type: 'tool-call', parent: tool.displayName, id: call.id, name: call.name, arguments: call.arguments });
          let output;
          let failed = false;
          try {
            if (!target) {
              throw new Error(`Unknown tool "${call.name}". Available tools: ${callableTools.map(t => t.alias).join(', ')}`);
            }
            if (target.kind === 'sys') {
              output = await workspace.callSysTool(target.target, call.arguments, { signal });
            } else if (target.kind === 'local') {
              output = await invokeTool(target.tool, call.arguments, '', nextShared, signal);
            } else if (target.kind === 'external') {
              throw new Error(`External tool "${target.target}" requires the local GPTScript CLI.`);
            } else {
              throw new Error(`Tool "${target.target}" is not defined in this script.`);
            }
          } catch (err) {
            if (signal?.aborted) throw err;
            failed = true;
            output = `ERROR: ${err.message}`;
          }
          onEvent?.({ type: 'tool-result', parent: tool.displayName, id: call.id, name: call.name, output, failed });
          resultBlocks.push({ id: call.id, name: call.name, ok: !failed, output: String(output ?? '') });
        }

        messages.push({
          role: 'user',
          content: 'Tool results:\n' + JSON.stringify(resultBlocks, null, 2) + '\nContinue and either call another tool or provide your final answer.',
        });
      }
    }

    const chatMessages = [];

    return {
      workspace,
      isChat: Boolean(parsed.entry.chat),
      async run(signal) {
        onEvent?.({ type: 'run-start', entry: parsed.entry.displayName, isChat: Boolean(parsed.entry.chat) });
        const output = await invokeTool(parsed.entry, entryArgs, entryRaw, [], signal, parsed.entry.chat ? chatMessages : null);
        onEvent?.({ type: 'run-done', output, files: workspace.snapshot(), steps: totalSteps });
        return { output, files: workspace.snapshot(), steps: totalSteps };
      },
      async sendChat(userText, signal) {
        if (!parsed.entry.chat) throw new Error('Current script does not have Chat: true.');
        const clean = String(userText ?? '').trim();
        if (!clean) throw new Error('Enter a message to send.');
        onEvent?.({ type: 'chat-user', text: clean });
        chatMessages.push({ role: 'user', content: clean });
        const output = await invokeTool(parsed.entry, entryArgs, entryRaw, [], signal, chatMessages);
        onEvent?.({ type: 'run-done', output, files: workspace.snapshot(), steps: totalSteps });
        return { output, files: workspace.snapshot(), steps: totalSteps };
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
