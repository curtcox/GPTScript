/* The GPTScript vocabulary this app knows: directives, how tools refer to each other, sys.* tools and shebangs.
 * The parser, runtime, workspace, graph, editor mode, autocomplete and Ask AI description all read it from here.
 * Pure data and lookups, zero dependencies. Works in browsers (global GPTScriptLanguage) and Node (CommonJS). */
(() => {
  // Regular-expression sources, for patterns that embed a name.
  const PARAM_NAME = '[A-Za-z_][A-Za-z0-9_-]*';
  const SYS_NAME = 'sys\\.[a-z0-9_.]+';
  const PLACEHOLDER = new RegExp(`\\$\\{(${PARAM_NAME})\\}`, 'g');

  /* One entry per directive, in the order the editor suggests them.
   * field: the parsed tool's property. label and aliases: its spellings; case, spaces, - and _ do not matter.
   * value: text, list (tool references), boolean, number (with valid and expects) or pairs ("key: value", with key the key's pattern).
   * expects: what to tell someone whose value does not fit.
   * relation: set when its tools are linked to the declaring tool.
   *   kind: the graph's edge kind; label: the edge's text;
   *   gives: callable (the tool may call them), shared (tools it calls may), global (every
   *   tool may) or context (they run before it). */
  const DIRECTIVES = [
    { field: 'name', label: 'Name', value: 'text', default: '' },
    { field: 'description', label: 'Description', value: 'text', default: '' },
    { field: 'tools', label: 'Tools', aliases: ['Tool'], value: 'list', relation: { kind: 'tool', gives: 'callable', label: '' } },
    { field: 'shareTools', label: 'Share Tools', aliases: ['Share Tool'], value: 'list', relation: { kind: 'share-tool', gives: 'shared', label: 'share' } },
    { field: 'globalTools', label: 'Global Tools', aliases: ['Global Tool'], value: 'list', relation: { kind: 'global-tool', gives: 'global', label: 'global' } },
    { field: 'agents', label: 'Agents', aliases: ['Agent'], value: 'list', relation: { kind: 'agent', gives: 'callable', label: '' } },
    { field: 'context', label: 'Context', value: 'list', relation: { kind: 'context', gives: 'context', label: 'context' } },
    { field: 'shareContext', label: 'Share Context', value: 'list', relation: { kind: 'share-context', gives: 'context', label: 'context' } },
    { field: 'params', label: 'Param', aliases: ['Parameter', 'Arg', 'Args'], value: 'pairs', key: PARAM_NAME, expects: 'Param directive must use "Param: name: description".' },
    { field: 'modelName', label: 'Model Name', aliases: ['Model'], value: 'text', default: '' },
    { field: 'globalModelName', label: 'Global Model Name', aliases: ['Global Model'], value: 'text', default: '' },
    { field: 'modelProvider', label: 'Model Provider', value: 'text', default: '' },
    { field: 'temperature', label: 'Temperature', value: 'number', default: null, valid: n => n >= 0 && n <= 2, expects: 'Temperature must be a number between 0 and 2.' },
    { field: 'maxTokens', label: 'Max Tokens', value: 'number', default: null, valid: n => Number.isInteger(n) && n >= 1, expects: 'Max Tokens must be a positive integer.' },
    { field: 'jsonResponse', label: 'JSON Response', value: 'boolean', default: false },
    { field: 'chat', label: 'Chat', value: 'boolean', default: false },
    { field: 'internalPrompt', label: 'Internal Prompt', value: 'boolean', default: true },
    { field: 'cache', label: 'Cache', value: 'boolean', default: true },
    { field: 'type', label: 'Type', value: 'text', default: 'tool' },
    { field: 'metadata', label: 'Metadata', value: 'pairs', key: '[^:]+' },
    { field: 'export', label: 'Export', value: 'list' },
    { field: 'exportContext', label: 'Export Context', value: 'list' },
    { field: 'credentials', label: 'Credentials', aliases: ['Credential'], value: 'list' },
    { field: 'shareCredentials', label: 'Share Credentials', aliases: ['Share Credential'], value: 'list' },
  ];

  const directiveKey = text => text.toLowerCase().replace(/[\s_-]+/g, '');
  const spellings = directive => [directive.label, ...(directive.aliases || [])];
  const byKey = new Map(DIRECTIVES.flatMap(directive => spellings(directive).map(text => [directiveKey(text), directive])));

  /** The directive a script line names, in any spelling, or undefined. */
  const findDirective = text => byKey.get(directiveKey(text));

  /** Every directive's value before a script sets it. Lists and pairs are new each time. */
  function directiveDefaults() {
    return Object.fromEntries(DIRECTIVES.map(({ field, value, default: initial }) => [
      field,
      value === 'list' ? [] : value === 'pairs' ? {} : initial,
    ]));
  }

  /** A regular-expression source that matches any spelling of the directives with this kind of value. */
  function directivePattern(value) {
    return DIRECTIVES.filter(directive => directive.value === value)
      .flatMap(spellings)
      .map(text => text.split(' ').join('[\\s_-]*'))
      .sort((a, b) => b.length - a.length)
      .join('|');
  }

  const RELATIONS = DIRECTIVES.filter(directive => directive.relation).map(({ field, relation }) => ({ field, ...relation }));

  /** The references a tool makes through relations that give `gives`. */
  const relatedRefs = (tool, gives) => RELATIONS.filter(relation => relation.gives === gives).flatMap(({ field }) => tool[field] || []);

  const filename = description => ({ filename: { description, aliases: ['path', 'file'] } });
  const directory = { description: 'Optional directory prefix (leave empty for workspace root).', aliases: ['path'] };

  /* params: what a model is told it can pass, with the other names it may use and the value when it passes none.
   * run(host, args, options): the browser's version, given the workspace and args under their declared names.
   * A tool without run needs the local GPTScript CLI. */
  const SYS_TOOLS = {
    'sys.read': {
      description: 'Reads the contents of a file from the virtual workspace.',
      params: filename('Relative path of the file to read.'),
      run: (host, args) => host.read(args.filename),
    },
    'sys.write': {
      description: 'Writes UTF-8 text content to a file in the virtual workspace.',
      params: { ...filename('Relative path of the file to write.'), content: { description: 'Full text content to write.', aliases: ['text'] } },
      run: (host, args) => host.write(args.filename, args.content),
    },
    'sys.ls': {
      description: 'Lists files in the virtual workspace or a directory prefix.',
      params: { dir: directory },
      run: (host, args) => host.ls(args.dir),
    },
    'sys.remove': {
      description: 'Removes a file from the virtual workspace.',
      params: filename('Relative path of the file to delete.'),
      run: (host, args) => host.remove(args.filename),
    },
    'sys.find': {
      description: 'Finds files in the virtual workspace matching a glob or substring pattern.',
      params: { pattern: { description: 'Glob (e.g. *.md) or substring pattern to match.', aliases: ['glob'], default: '*' }, dir: directory },
      run: (host, args) => host.find(args.pattern, args.dir),
    },
    'sys.stat': {
      description: 'Returns byte size and line count metadata for a workspace file.',
      params: filename('Relative path of the file to inspect.'),
      run: (host, args) => host.stat(args.filename),
    },
    'sys.time.now': {
      description: 'Returns the current date and time in ISO-8601 UTC format.',
      run: host => host.now().toISOString(),
    },
    'sys.http.html2text': {
      description: 'Fetches an HTTPS URL and converts HTML content into readable plain text (subject to browser CORS).',
      params: { url: { description: 'The https:// URL to fetch.', aliases: ['uri'] } },
      run: (host, args, { signal }) => host.httpHtml2Text(args.url, signal),
    },
    'sys.prompt': {
      description: 'Prompts the user for interactive input and returns their response.',
      params: { message: { description: 'Question or prompt shown to the user.', aliases: ['prompt'], default: 'Input requested by script:' } },
      run: (host, args, { signal }) => host.promptUser(args, signal),
    },
    'sys.echo': {
      description: 'Returns text directly.',
      params: { text: { description: 'Text to return.', aliases: ['message'] } },
      run: (host, args) => String(args.text),
    },
    'sys.exec': {},
    'sys.download': {},
    'sys.abort': {},
    'sys.getenv': {},
    'sys.chat.current': {},
    'sys.chat.finish': {},
  };

  const sysTools = new Map(Object.entries(SYS_TOOLS).map(([name, { params = {}, ...tool }]) => [name, { name, params, ...tool }]));

  /** The sys.* tool with this name in any case, or undefined. */
  const findSysTool = name => sysTools.get(String(name ?? '').toLowerCase());

  /** Passed arguments under their declared names: the first given of the name and its aliases, or the default. */
  function sysToolArgs(tool, args) {
    const passed = args || {};
    return Object.fromEntries(Object.entries(tool.params).map(([name, { aliases = [], default: initial = '' }]) => [
      name,
      [name, ...aliases].map(key => passed[key]).find(value => value != null) ?? initial,
    ]));
  }

  // How a tool body that starts with #! runs in the browser. names: its short forms, the one to show first.
  const SHEBANGS = [
    { kind: 'echo', names: ['#!sys.echo'], line: '#!sys.echo', match: /^sys\.echo\b/i },
    { kind: 'js', names: ['#!node', '#!js'], line: '#!/usr/bin/env node', match: /^(?:(?:\/usr\/bin\/env\s+)?(?:node|js|javascript)|\/.*\/node)\b/i },
  ];

  const shebangLabel = kind => SHEBANGS.find(shebang => shebang.kind === kind)?.names[0];

  /** What the editor offers while typing. A boolean is offered with the value that changes something. */
  function completions() {
    return [
      ...DIRECTIVES.map(({ label, value, default: initial }) => `${label}: ${value === 'boolean' ? !initial : ''}`),
      ...SHEBANGS.map(shebang => shebang.line),
      ...[...sysTools.values()].filter(tool => tool.run).map(tool => tool.name),
    ];
  }

  const GPTScriptLanguage = {
    PARAM_NAME,
    SYS_NAME,
    PLACEHOLDER,
    DIRECTIVES,
    RELATIONS,
    SHEBANGS,
    findDirective,
    directiveDefaults,
    directivePattern,
    relatedRefs,
    findSysTool,
    sysToolArgs,
    shebangLabel,
    completions,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptLanguage;
  else globalThis.GPTScriptLanguage = GPTScriptLanguage;
})();
