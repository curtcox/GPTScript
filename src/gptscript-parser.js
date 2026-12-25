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

  const diagnostic = (severity, line, message) => ({ line, column: 0, severity, message });

  const DIRECTIVE_LINE = /^([A-Za-z][A-Za-z0-9 _-]{0,36}):\s*(.*)$/;
  const MAX_DIRECTIVE_WORDS = 3;

  const isBlank = line => !line.trim();
  const isComment = line => /^\s*#(?!!)/.test(line);

  /** Reads the directives that start at line `from` onto the tool. Returns the line after them. */
  function readDirectives(tool, rawLines, from, startLine) {
    let seenDirective = false;
    for (let idx = from; idx < rawLines.length; idx++) {
      const line = rawLines[idx];
      if (isBlank(line) && seenDirective) return idx + 1;
      if (isBlank(line) || isComment(line)) continue;

      const [, name, value] = line.match(DIRECTIVE_LINE) ?? [];
      if (!name) return idx;
      const spelling = name.trim();
      const directive = Language.findDirective(spelling);
      // A line like "Note: hello" is prose before any directive, and so is a longer one after them.
      if (!directive && (!seenDirective || spelling.split(/\s+/).length > MAX_DIRECTIVE_WORDS)) return idx;

      seenDirective = true;
      const lineNo = startLine + idx;
      if (!directive) {
        tool.diagnostics.push(diagnostic('warning', lineNo, `Unrecognized directive "${spelling}".`));
        continue;
      }
      tool.directiveLines[directive.field] ??= lineNo;
      const problem = setDirective(tool, directive, value.trim(), { spelling, line: lineNo });
      if (problem) tool.diagnostics.push(diagnostic('error', lineNo, problem));
    }
    return rawLines.length;
  }

  /** Reads the tool's prompt or program, which starts at the first line that is not blank. */
  function readBody(tool, rawLines, from, startLine) {
    let idx = from;
    while (idx < rawLines.length && isBlank(rawLines[idx])) idx++;
    const lines = rawLines.slice(idx).map(line => (line.startsWith('\\---') ? line.slice(1) : line));
    while (lines.length && isBlank(lines.at(-1))) lines.pop();

    const { kind, interpreter } = classifyShebang(lines[0]);
    Object.assign(tool, { bodyStartLine: startLine + idx, kind, interpreter, body: (kind === 'prompt' ? lines : lines.slice(1)).join('\n') });
  }

  function parseBlock({ lines, startLine }) {
    const first = lines.findIndex(line => !isBlank(line));
    if (first === -1) return null;
    const tool = {
      ...Language.directiveDefaults(),
      startLine: startLine + first,
      endLine: startLine + lines.length - 1,
      directiveLines: {},
      diagnostics: [],
    };
    readBody(tool, lines, readDirectives(tool, lines, first, startLine), startLine);
    return tool;
  }

  /** The script's blocks, which a line of --- separates. */
  function splitBlocks(text) {
    const blocks = [{ lines: [], startLine: 1 }];
    text.split('\n').forEach((line, index) => {
      if (/^---\s*$/.test(line)) blocks.push({ lines: [], startLine: index + 2 });
      else blocks.at(-1).lines.push(line);
    });
    return blocks;
  }

  /** Gives each tool its place and shown name, and finds the ones that references can reach. */
  function indexTools(tools) {
    const byName = new Map();
    const diagnostics = [];
    tools.forEach((tool, index) => {
      tool.index = index;
      tool.displayName = tool.name || (index === 0 ? '(entry)' : `(tool ${index + 1})`);
      diagnostics.push(...tool.diagnostics);
      const key = tool.name.toLowerCase();
      if (!key) {
        if (index > 0) diagnostics.push(diagnostic('warning', tool.startLine, 'Sub-tool has no Name directive and cannot be referenced by name.'));
      } else if (byName.has(key)) {
        diagnostics.push(diagnostic('error', tool.directiveLines.name, `Duplicate tool name "${tool.name}".`));
      } else {
        byName.set(key, tool);
      }
    });
    return { byName, diagnostics };
  }

  function checkReference(ref, byName) {
    if (ref.kind === 'external') {
      return ['warning', `External tool "${ref.target}" cannot be fetched in browser-only mode; download the .gpt file to run with the local GPTScript CLI.`];
    }
    if (ref.kind === 'local') return byName.has(ref.target.toLowerCase()) ? null : ['error', `Tool "${ref.target}" is not defined in this script.`];
    const sysTool = Language.findSysTool(ref.target);
    if (!sysTool) return ['warning', `Unknown system tool "${ref.target}".`];
    return sysTool.run ? null : ['warning', `"${ref.target}" requires the local GPTScript CLI and is unavailable in the browser sandbox.`];
  }

  // What to tell the author about one tool. Each yields [severity, line, message].
  const CHECKS = [
    function* references(tool, byName) {
      for (const ref of Language.RELATIONS.flatMap(({ field }) => tool[field])) {
        const problem = checkReference(ref, byName);
        if (problem) yield [problem[0], ref.line, problem[1]];
      }
    },
    function* credentials({ credentials, shareCredentials, directiveLines }) {
      if (credentials.length || shareCredentials.length) {
        yield ['warning', directiveLines.credentials || directiveLines.shareCredentials,
          'Credential tools require the local GPTScript CLI; browser runs use Fragment Kit AI settings for LLM access.'];
      }
    },
    function* shebang({ kind, interpreter, bodyStartLine }) {
      if (kind === 'unsupported') {
        const supported = Language.SHEBANGS.flatMap(({ names }) => names).join(', ');
        yield ['warning', bodyStartLine, `Shebang "#!${interpreter}" cannot execute in the browser. Supported shebangs: ${supported}.`];
      }
    },
    function* emptyPrompt({ kind, body, tools, context, startLine, displayName }) {
      if (kind === 'prompt' && !body.trim() && !tools.length && !context.length) yield ['warning', startLine, `Tool "${displayName}" has an empty prompt body.`];
    },
    function* jsonInstructions({ jsonResponse, body, directiveLines }) {
      if (jsonResponse && !/json/i.test(body)) {
        yield ['warning', directiveLines.jsonResponse, 'JSON Response is true, but the prompt body does not mention JSON format instructions.'];
      }
    },
    function* placeholders({ kind, body, params, bodyStartLine }) {
      if (kind !== 'prompt' && kind !== 'echo') return;
      const declared = new Set(Object.keys(params).map(name => name.toLowerCase()));
      for (const name of extractInterpolations(body)) {
        if (!declared.has(name.toLowerCase())) yield ['warning', bodyStartLine, `Placeholder "\${${name}}" is not declared in a Param directive.`];
      }
    },
  ];

  /** Every tool whose Context tools lead back to itself. */
  function findContextCycles(tools, byName) {
    const visiting = new Set();
    const visited = new Set();
    const cycles = [];
    function walk(tool) {
      if (visiting.has(tool)) {
        cycles.push(diagnostic('error', tool.directiveLines.context || tool.startLine, `Circular Context dependency involving "${tool.displayName}".`));
        return;
      }
      if (visited.has(tool)) return;
      visiting.add(tool);
      for (const ref of Language.relatedRefs(tool, 'context')) {
        const target = ref.kind === 'local' && byName.get(ref.target.toLowerCase());
        if (target) walk(target);
      }
      visiting.delete(tool);
      visited.add(tool);
    }
    tools.forEach(walk);
    return cycles;
  }

  const noScript = message => ({ tools: [], entry: null, globalModelName: '', globalTools: [], diagnostics: [diagnostic('error', 1, message)], ok: false });

  function parseGPTScript(source) {
    const text = String(source ?? '').replace(/\r\n/g, '\n');
    if (!text.trim()) return noScript('Script is empty. Add a prompt or tool definition.');
    const tools = splitBlocks(text).map(parseBlock).filter(Boolean);
    if (!tools.length) return noScript('No tool definitions found.');

    const { byName, diagnostics } = indexTools(tools);
    for (const tool of tools) {
      for (const check of CHECKS) for (const found of check(tool, byName)) diagnostics.push(diagnostic(...found));
    }
    diagnostics.push(...findContextCycles(tools, byName));

    return {
      tools,
      entry: tools[0],
      byName,
      globalModelName: tools.find(tool => tool.globalModelName)?.globalModelName ?? '',
      globalTools: tools.flatMap(tool => Language.relatedRefs(tool, 'global')),
      diagnostics,
      ok: !diagnostics.some(({ severity }) => severity === 'error'),
    };
  }

  // The ways to pass a named argument: --name value, --name="quoted value", or a "name: value" line.
  const FLAG_START = new RegExp(`^--${Language.PARAM_NAME}`);
  const FLAG = new RegExp(String.raw`--(${Language.PARAM_NAME})(?:=|\s+)(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\S+))`, 'g');
  const ARGUMENT_LINE = new RegExp(String.raw`^\s*(${Language.PARAM_NAME})\s*[:=]\s*(.+)\s*$`);

  /** Arguments given as a JSON object, or null. */
  function jsonArgs(text) {
    if (!text.startsWith('{') || !text.endsWith('}')) return null;
    try {
      const entries = Object.entries(JSON.parse(text));
      return Object.fromEntries(entries.map(([name, value]) => [name, typeof value === 'string' ? value : JSON.stringify(value)]));
    } catch {
      return null;
    }
  }

  /** Arguments given as --name value flags, or null. */
  function flagArgs(text) {
    if (!FLAG_START.test(text)) return null;
    const entries = [...text.matchAll(FLAG)].map(([, name, double, single, plain]) => [name, (double ?? single ?? plain).replace(/\\(["'])/g, '$1')]);
    return entries.length ? Object.fromEntries(entries) : null;
  }

  /** Arguments given as "name: value" or "name=value" lines, for the names the tool declares, or null. */
  function lineArgs(text, paramNames) {
    if (paramNames.length < 2) return null;
    const entries = text.split('\n').flatMap(line => {
      const [, name, value] = line.match(ARGUMENT_LINE) ?? [];
      const declared = name && paramNames.find(param => param.toLowerCase() === name.toLowerCase());
      return declared ? [[declared, value]] : [];
    });
    return entries.length ? Object.fromEntries(entries) : null;
  }

  /** The arguments in what the person typed. Text in no known form is the first declared parameter. */
  function parseInputArgs(rawInput, paramNames = []) {
    const rawText = String(rawInput ?? '').trim();
    if (!rawText) return { args: {}, rawText };
    const args = jsonArgs(rawText) ?? flagArgs(rawText) ?? lineArgs(rawText, paramNames) ?? (paramNames.length ? { [paramNames[0]]: rawText } : {});
    return { args, rawText };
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
