/* GPTScript (.gpt) parser, static analyzer, input parser, and CLI exporter.
 * Pure JS, zero dependencies. Works in browsers (global GPTScriptParser) and Node (CommonJS). */
(() => {
  const Language = typeof module !== 'undefined' && module.exports ? require('./gptscript-language.js') : globalThis.GPTScriptLanguage;

  function splitList(value) {
    return value
      .split(',')
      .map(item => item.trim())
      .filter(Boolean);
  }

  const SYS_REF = new RegExp(`^${Language.SYS_NAME}$`, 'i');

  function parseToolRef(raw) {
    const cleaned = raw.trim();
    const aliasMatch = cleaned.match(/^(.+?)\s+as\s+([A-Za-z0-9_.-]+)$/i);
    const target = (aliasMatch ? aliasMatch[1] : cleaned).trim();
    const alias = aliasMatch ? aliasMatch[2].trim() : null;
    const isExternal = /^(?:https?:\/\/|github\.com\/|\.\.?\/|\/)/i.test(target) || target.includes('/');
    const isSys = SYS_REF.test(target);
    return {
      raw: cleaned,
      target,
      alias: alias || target,
      kind: isSys ? 'sys' : isExternal ? 'external' : 'local',
    };
  }

  function classifyShebang(firstLine) {
    if (!firstLine || !firstLine.startsWith('#!')) return { kind: 'prompt', interpreter: null };
    const spec = firstLine.slice(2).trim();
    const shebang = Language.SHEBANGS.find(({ match }) => match.test(spec));
    if (shebang) return { kind: shebang.kind, interpreter: spec };
    return { kind: 'unsupported', interpreter: spec };
  }

  function extractInterpolations(text) {
    return [...new Set([...text.matchAll(Language.PLACEHOLDER)].map(match => match[1]))];
  }

  function parseBoolean(value) {
    const lower = value.trim().toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
    return null;
  }

  /** Puts a directive's value on the tool. Returns what is wrong with it, if anything. */
  function setDirective(tool, { field, value, key, valid, expects }, text, { spelling, line }) {
    if (value === 'list') {
      tool[field].push(...splitList(text).map(item => ({ ...parseToolRef(item), line })));
    } else if (value === 'pairs') {
      const pair = text.match(new RegExp(`^(${key})\\s*:\\s*(.*)$`));
      if (!pair) return expects;
      tool[field][pair[1].trim()] = pair[2].trim();
    } else if (value === 'number') {
      const number = Number(text);
      if (!text || !Number.isFinite(number) || !valid(number)) return expects;
      tool[field] = number;
    } else if (value === 'boolean') {
      const bool = parseBoolean(text);
      if (bool === null) return `${spelling} must be true or false.`;
      tool[field] = bool;
    } else {
      tool[field] = text;
    }
    return undefined;
  }

  function parseBlock(rawLines, startLine) {
    const tool = {
      ...Language.directiveDefaults(),
      body: '',
      kind: 'prompt',
      interpreter: null,
      startLine,
      endLine: startLine + Math.max(0, rawLines.length - 1),
      bodyStartLine: startLine,
      directiveLines: {},
      diagnostics: [],
    };

    let idx = 0;
    // Skip leading blank lines
    while (idx < rawLines.length && !rawLines[idx].trim()) idx++;
    if (idx >= rawLines.length) return null;
    tool.startLine = startLine + idx;

    // Parse preamble directives until first non-directive, non-comment, non-blank line
    let seenDirective = false;
    for (; idx < rawLines.length; idx++) {
      const line = rawLines[idx];
      const lineNo = startLine + idx;
      const trimmed = line.trim();
      if (!trimmed) {
        if (seenDirective) {
          idx++;
          break;
        }
        continue;
      }
      if (trimmed.startsWith('#!')) break;
      if (trimmed.startsWith('#')) continue;

      const match = line.match(/^([A-Za-z][A-Za-z0-9 _-]{0,36}):\s*(.*)$/);
      if (!match) break;

      const spelling = match[1].trim();
      const directive = Language.findDirective(spelling);
      if (!directive) {
        // If we haven't seen any directives yet and it looks like prose with a colon (e.g. "Note: hello"), treat as body.
        if (!seenDirective) break;
        // If after directives, check if key is short/directive-like vs prose
        if (spelling.split(/\s+/).length > 3) break;
        tool.diagnostics.push({
          line: lineNo,
          column: 0,
          severity: 'warning',
          message: `Unrecognized directive "${spelling}".`,
        });
        seenDirective = true;
        continue;
      }

      seenDirective = true;
      tool.directiveLines[directive.field] ??= lineNo;
      const problem = setDirective(tool, directive, match[2].trim(), { spelling, line: lineNo });
      if (problem) tool.diagnostics.push({ line: lineNo, column: 0, severity: 'error', message: problem });
    }

    // Skip blank lines between preamble and body
    while (idx < rawLines.length && !rawLines[idx].trim()) idx++;
    tool.bodyStartLine = startLine + idx;
    const bodyLines = rawLines.slice(idx).map(l => (l.startsWith('\\---') ? l.slice(1) : l));
    // Trim trailing blank lines
    while (bodyLines.length && !bodyLines[bodyLines.length - 1].trim()) bodyLines.pop();

    const shebang = classifyShebang(bodyLines[0]);
    tool.kind = shebang.kind;
    tool.interpreter = shebang.interpreter;
    if (shebang.kind === 'prompt') {
      tool.body = bodyLines.join('\n');
    } else {
      tool.body = bodyLines.slice(1).join('\n');
    }

    return tool;
  }

  function parseGPTScript(source) {
    const text = String(source ?? '').replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    const diagnostics = [];

    if (!text.trim()) {
      diagnostics.push({ line: 1, column: 0, severity: 'error', message: 'Script is empty. Add a prompt or tool definition.' });
      return { tools: [], entry: null, globalModelName: '', globalTools: [], diagnostics, ok: false };
    }

    const blocks = [];
    let current = [];
    let blockStart = 1;
    for (let i = 0; i < lines.length; i++) {
      if (/^---\s*$/.test(lines[i])) {
        blocks.push({ lines: current, startLine: blockStart });
        current = [];
        blockStart = i + 2;
      } else {
        current.push(lines[i]);
      }
    }
    blocks.push({ lines: current, startLine: blockStart });

    const tools = [];
    for (const block of blocks) {
      const parsed = parseBlock(block.lines, block.startLine);
      if (parsed) tools.push(parsed);
    }

    if (!tools.length) {
      diagnostics.push({ line: 1, column: 0, severity: 'error', message: 'No tool definitions found.' });
      return { tools: [], entry: null, globalModelName: '', globalTools: [], diagnostics, ok: false };
    }

    // Assign default name to entry tool if unnamed; track duplicates
    const byName = new Map();
    let globalModelName = '';
    const globalTools = [];

    tools.forEach((tool, index) => {
      if (index === 0 && !tool.name) tool.displayName = '(entry)';
      else tool.displayName = tool.name || `(tool ${index + 1})`;
      tool.index = index;
      if (tool.globalModelName && !globalModelName) globalModelName = tool.globalModelName;
      if (tool.globalTools.length) globalTools.push(...tool.globalTools);
      diagnostics.push(...tool.diagnostics);

      if (tool.name) {
        const key = tool.name.toLowerCase();
        if (byName.has(key)) {
          diagnostics.push({
            line: tool.directiveLines.name || tool.startLine,
            column: 0,
            severity: 'error',
            message: `Duplicate tool name "${tool.name}".`,
          });
        } else {
          byName.set(key, tool);
        }
      } else if (index > 0) {
        diagnostics.push({
          line: tool.startLine,
          column: 0,
          severity: 'warning',
          message: 'Sub-tool has no Name directive and cannot be referenced by name.',
        });
      }
    });

    // Validate references, bodies, interpolations, browser capabilities
    for (const tool of tools) {
      const allRefs = Language.RELATIONS.flatMap(({ field }) => tool[field]);
      for (const ref of allRefs) {
        if (ref.kind === 'local') {
          if (!byName.has(ref.target.toLowerCase())) {
            diagnostics.push({
              line: ref.line || tool.startLine,
              column: 0,
              severity: 'error',
              message: `Tool "${ref.target}" is not defined in this script.`,
            });
          }
        } else if (ref.kind === 'sys') {
          const sysTool = Language.findSysTool(ref.target);
          if (!sysTool) {
            diagnostics.push({
              line: ref.line || tool.startLine,
              column: 0,
              severity: 'warning',
              message: `Unknown system tool "${ref.target}".`,
            });
          } else if (!sysTool.run) {
            diagnostics.push({
              line: ref.line || tool.startLine,
              column: 0,
              severity: 'warning',
              message: `"${ref.target}" requires the local GPTScript CLI and is unavailable in the browser sandbox.`,
            });
          }
        } else if (ref.kind === 'external') {
          diagnostics.push({
            line: ref.line || tool.startLine,
            column: 0,
            severity: 'warning',
            message: `External tool "${ref.target}" cannot be fetched in browser-only mode; download the .gpt file to run with the local GPTScript CLI.`,
          });
        }
      }

      if (tool.credentials.length || tool.shareCredentials.length) {
        diagnostics.push({
          line: tool.directiveLines.credentials || tool.directiveLines.shareCredentials || tool.startLine,
          column: 0,
          severity: 'warning',
          message: 'Credential tools require the local GPTScript CLI; browser runs use Fragment Kit AI settings for LLM access.',
        });
      }

      if (tool.kind === 'unsupported') {
        diagnostics.push({
          line: tool.bodyStartLine,
          column: 0,
          severity: 'warning',
          message: `Shebang "#!${tool.interpreter}" cannot execute in the browser. Supported shebangs: ${Language.SHEBANGS.flatMap(shebang => shebang.names).join(', ')}.`,
        });
      }

      if (tool.kind === 'prompt' && !tool.body.trim() && tool.tools.length === 0 && tool.context.length === 0) {
        diagnostics.push({
          line: tool.startLine,
          column: 0,
          severity: 'warning',
          message: `Tool "${tool.displayName}" has an empty prompt body.`,
        });
      }

      if (tool.jsonResponse && !/json/i.test(tool.body)) {
        diagnostics.push({
          line: tool.directiveLines.jsonResponse || tool.startLine,
          column: 0,
          severity: 'warning',
          message: 'JSON Response is true, but the prompt body does not mention JSON format instructions.',
        });
      }

      if (tool.kind === 'prompt' || tool.kind === 'echo') {
        const declared = new Set(Object.keys(tool.params).map(k => k.toLowerCase()));
        for (const name of extractInterpolations(tool.body)) {
          if (!declared.has(name.toLowerCase())) {
            diagnostics.push({
              line: tool.bodyStartLine,
              column: 0,
              severity: 'warning',
              message: `Placeholder "\${${name}}" is not declared in a Param directive.`,
            });
          }
        }
      }
    }

    // Detect Context cycles
    const visiting = new Set();
    const visited = new Set();
    function walkContext(tool) {
      const id = tool.index;
      if (visiting.has(id)) {
        diagnostics.push({
          line: tool.directiveLines.context || tool.startLine,
          column: 0,
          severity: 'error',
          message: `Circular Context dependency involving "${tool.displayName}".`,
        });
        return;
      }
      if (visited.has(id)) return;
      visiting.add(id);
      for (const ref of Language.relatedRefs(tool, 'context')) {
        if (ref.kind === 'local') {
          const target = byName.get(ref.target.toLowerCase());
          if (target) walkContext(target);
        }
      }
      visiting.delete(id);
      visited.add(id);
    }
    for (const tool of tools) walkContext(tool);

    const hasError = diagnostics.some(d => d.severity === 'error');
    return {
      tools,
      entry: tools[0],
      byName,
      globalModelName,
      globalTools,
      diagnostics,
      ok: !hasError,
    };
  }

  // The ways to pass a named argument: --name value, --name="quoted value", or a "name: value" line.
  const FLAG_START = new RegExp(`^--${Language.PARAM_NAME}`);
  const FLAG = new RegExp(String.raw`--(${Language.PARAM_NAME})(?:=|\s+)(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\S+))`, 'g');
  const ARGUMENT_LINE = new RegExp(String.raw`^\s*(${Language.PARAM_NAME})\s*[:=]\s*(.+)\s*$`);

  function parseInputArgs(rawInput, paramNames = []) {
    const text = String(rawInput ?? '').trim();
    if (!text) return { args: {}, rawText: '', promptLines: [] };

    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const args = {};
          for (const [k, v] of Object.entries(parsed)) args[k] = typeof v === 'string' ? v : JSON.stringify(v);
          return { args, rawText: text, promptLines: [] };
        }
      } catch {
        // Fall through to flag/plain parsing
      }
    }

    // Check CLI-style --key value flags
    if (FLAG_START.test(text)) {
      const args = {};
      for (const match of text.matchAll(FLAG)) {
        args[match[1]] = (match[2] ?? match[3] ?? match[4] ?? '').replace(/\\"/g, '"').replace(/\\'/g, "'");
      }
      if (Object.keys(args).length) return { args, rawText: text, promptLines: [] };
    }

    // If the entry tool has exactly one declared Param, bind the whole text to it
    const args = {};
    if (paramNames.length === 1) {
      args[paramNames[0]] = text;
    } else if (paramNames.length > 1) {
      // Support simple "key: value" or "key=value" lines
      const lines = text.split('\n');
      let matchedAny = false;
      for (const line of lines) {
        const m = line.match(ARGUMENT_LINE);
        if (m && paramNames.some(p => p.toLowerCase() === m[1].toLowerCase())) {
          const exact = paramNames.find(p => p.toLowerCase() === m[1].toLowerCase());
          args[exact] = m[2];
          matchedAny = true;
        }
      }
      if (!matchedAny) args[paramNames[0]] = text;
    }
    return {
      args,
      rawText: text,
      promptLines: text.split('\n').filter(Boolean),
    };
  }

  function shellQuote(value) {
    return `'${String(value).replace(/'/g, `'\\''`)}'`;
  }

  function formatCliCommand(parsed, rawInput = '', fileName = 'script.gpt') {
    const parts = ['gptscript', fileName];
    const params = parsed?.entry ? Object.keys(parsed.entry.params) : [];
    const { args, rawText } = parseInputArgs(rawInput, params);
    const argEntries = Object.entries(args);
    if (argEntries.length) {
      for (const [key, val] of argEntries) parts.push(`--${key}`, shellQuote(val));
    } else if (rawText) {
      parts.push(shellQuote(rawText));
    }
    return parts.join(' ');
  }

  const GPTScriptParser = {
    parseGPTScript,
    parseInputArgs,
    formatCliCommand,
    extractInterpolations,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptParser;
  else globalThis.GPTScriptParser = GPTScriptParser;
})();
