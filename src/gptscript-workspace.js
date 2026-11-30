/* Virtual in-memory workspace and built-in GPTScript sys.* tools for browser execution.
 * Pure JS, zero dependencies. Works in browsers (global GPTScriptWorkspace) and Node (CommonJS). */
(() => {
  const MAX_FILES = 64;
  const MAX_FILE_BYTES = 512 * 1024;
  const MAX_HTTP_BYTES = 512 * 1024;

  const BUILT_IN_SPECS = {
    'sys.read': {
      description: 'Reads the contents of a file from the virtual workspace.',
      params: { filename: 'Relative path of the file to read.' },
    },
    'sys.write': {
      description: 'Writes UTF-8 text content to a file in the virtual workspace.',
      params: { filename: 'Relative path of the file to write.', content: 'Full text content to write.' },
    },
    'sys.ls': {
      description: 'Lists files in the virtual workspace or a directory prefix.',
      params: { dir: 'Optional directory prefix (leave empty for workspace root).' },
    },
    'sys.remove': {
      description: 'Removes a file from the virtual workspace.',
      params: { filename: 'Relative path of the file to delete.' },
    },
    'sys.find': {
      description: 'Finds files in the virtual workspace matching a glob or substring pattern.',
      params: { pattern: 'Glob (e.g. *.md) or substring pattern to match.', dir: 'Optional directory prefix.' },
    },
    'sys.stat': {
      description: 'Returns byte size and line count metadata for a workspace file.',
      params: { filename: 'Relative path of the file to inspect.' },
    },
    'sys.time.now': {
      description: 'Returns the current date and time in ISO-8601 UTC format.',
      params: {},
    },
    'sys.http.html2text': {
      description: 'Fetches an HTTPS URL and converts HTML content into readable plain text (subject to browser CORS).',
      params: { url: 'The https:// URL to fetch.' },
    },
    'sys.prompt': {
      description: 'Prompts the user for interactive input and returns their response.',
      params: { message: 'Question or prompt shown to the user.' },
    },
    'sys.echo': {
      description: 'Returns text directly.',
      params: {},
    },
  };

  function sanitizePath(raw) {
    if (typeof raw !== 'string') throw new Error('File path must be a string.');
    const clean = raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
    if (!clean || clean.length > 200 || clean.includes('\0')) throw new Error(`Invalid file path: "${raw}".`);
    const parts = clean.split('/');
    if (parts.some(p => !p || p === '.' || p === '..')) throw new Error(`Path cannot traverse directories: "${raw}".`);
    return parts.join('/');
  }

  function utf8Bytes(text) {
    return new TextEncoder().encode(String(text ?? '')).length;
  }

  function htmlToText(html) {
    return String(html ?? '')
      .replace(/<(script|style|noscript|svg|head)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/?(?:p|div|section|article|header|footer|h[1-6]|li|tr|br|hr|blockquote|pre)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  function globToRegex(pattern) {
    const escaped = String(pattern ?? '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp(escaped, 'i');
  }

  function interpolateTemplate(template, args = {}) {
    const lowerMap = new Map();
    for (const [k, v] of Object.entries(args || {})) lowerMap.set(k.toLowerCase(), String(v ?? ''));
    return String(template ?? '').replace(/\$\{([A-Za-z_][A-Za-z0-9_-]*)\}/g, (full, name) => {
      if (Object.hasOwn(args, name)) return String(args[name] ?? '');
      if (lowerMap.has(name.toLowerCase())) return lowerMap.get(name.toLowerCase());
      return '';
    });
  }

  function createWorkspace(initialFiles = {}, options = {}) {
    const files = new Map();
    for (const [key, value] of Object.entries(initialFiles || {})) {
      files.set(sanitizePath(key), String(value ?? ''));
    }
    const fetchImpl = options.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const promptQueue = [...(options.promptLines || [])];
    const onPrompt = options.onPrompt || null;
    const onChange = options.onChange || null;

    function snapshot() {
      const out = {};
      for (const key of [...files.keys()].sort()) out[key] = files.get(key);
      return out;
    }

    function read(rawPath) {
      const p = sanitizePath(rawPath);
      if (!files.has(p)) throw new Error(`File not found in virtual workspace: ${p}`);
      return files.get(p);
    }

    function write(rawPath, content) {
      const p = sanitizePath(rawPath);
      const text = String(content ?? '');
      if (utf8Bytes(text) > MAX_FILE_BYTES) throw new Error(`File "${p}" exceeds the 512 KiB virtual workspace limit.`);
      if (!files.has(p) && files.size >= MAX_FILES) throw new Error(`Virtual workspace reached maximum of ${MAX_FILES} files.`);
      const previous = files.has(p) ? files.get(p) : null;
      files.set(p, text);
      onChange?.({ action: 'write', path: p, previous, content: text });
      return `Wrote ${utf8Bytes(text)} bytes to ${p}`;
    }

    function remove(rawPath) {
      const p = sanitizePath(rawPath);
      if (!files.has(p)) throw new Error(`File not found in virtual workspace: ${p}`);
      const previous = files.get(p);
      files.delete(p);
      onChange?.({ action: 'remove', path: p, previous, content: null });
      return `Removed ${p}`;
    }

    function ls(dir = '') {
      const prefix = String(dir ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
      const names = [...files.keys()]
        .filter(k => !prefix || k === prefix || k.startsWith(prefix + '/'))
        .sort();
      return names.length ? names.join('\n') : '(workspace is empty)';
    }

    function find(pattern = '*', dir = '') {
      const prefix = String(dir ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
      const re = globToRegex(pattern || '*');
      const matches = [...files.keys()]
        .filter(k => (!prefix || k === prefix || k.startsWith(prefix + '/')) && re.test(k))
        .sort();
      return matches.length ? matches.join('\n') : '(no matching files)';
    }

    function stat(rawPath) {
      const p = sanitizePath(rawPath);
      if (!files.has(p)) throw new Error(`File not found in virtual workspace: ${p}`);
      const text = files.get(p);
      const lines = text ? text.split('\n').length : 0;
      return JSON.stringify({ path: p, bytes: utf8Bytes(text), lines });
    }

    async function httpHtml2Text(rawUrl, signal) {
      if (!fetchImpl) throw new Error('Network fetch is unavailable in this environment.');
      let parsed;
      try {
        parsed = new URL(String(rawUrl ?? '').trim());
      } catch {
        throw new Error(`Invalid URL for sys.http.html2text: "${rawUrl}".`);
      }
      const isLoopback = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
      if (parsed.protocol !== 'https:' && !isLoopback) {
        throw new Error('sys.http.html2text only allows https:// URLs (or loopback http:// during local development).');
      }
      let response;
      try {
        response = await fetchImpl(parsed.href, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      } catch (err) {
        if (signal?.aborted) throw err;
        throw new Error(`Failed to fetch ${parsed.href} (the target site may block browser CORS requests).`);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${parsed.href}.`);
      const text = await response.text();
      const bounded = text.length > MAX_HTTP_BYTES ? text.slice(0, MAX_HTTP_BYTES) : text;
      const contentType = response.headers?.get?.('content-type') || '';
      return /html/i.test(contentType) || /<html|<body|<p\b/i.test(bounded) ? htmlToText(bounded) : bounded.trim();
    }

    async function promptUser(args, signal) {
      const message = String(args?.message ?? args?.prompt ?? 'Input requested by script:');
      if (promptQueue.length) return promptQueue.shift();
      if (onPrompt) return String(await onPrompt({ message, args, signal }));
      throw new Error(`sys.prompt requested input ("${message}"), but no interactive handler or input lines were provided.`);
    }

    function applyPatches(patches = []) {
      for (const patch of patches) {
        if (patch.action === 'write') write(patch.path, patch.content);
        else if (patch.action === 'remove') remove(patch.path);
      }
    }

    async function callSysTool(name, args = {}, { signal } = {}) {
      const lower = String(name ?? '').toLowerCase();
      if (lower === 'sys.read') return read(args.filename ?? args.path ?? args.file ?? '');
      if (lower === 'sys.write') return write(args.filename ?? args.path ?? args.file ?? '', args.content ?? args.text ?? '');
      if (lower === 'sys.ls') return ls(args.dir ?? args.path ?? '');
      if (lower === 'sys.remove') return remove(args.filename ?? args.path ?? args.file ?? '');
      if (lower === 'sys.find') return find(args.pattern ?? args.glob ?? '*', args.dir ?? args.path ?? '');
      if (lower === 'sys.stat') return stat(args.filename ?? args.path ?? args.file ?? '');
      if (lower === 'sys.time.now') return (options.now ? options.now() : new Date()).toISOString();
      if (lower === 'sys.http.html2text') return httpHtml2Text(args.url ?? args.uri ?? '', signal);
      if (lower === 'sys.prompt') return promptUser(args, signal);
      if (lower === 'sys.echo') return String(args.text ?? args.message ?? '');
      throw new Error(`"${name}" requires the local GPTScript CLI and is not available in the browser sandbox.`);
    }

    return {
      snapshot,
      read,
      write,
      remove,
      ls,
      find,
      stat,
      applyPatches,
      callSysTool,
    };
  }

  const GPTScriptWorkspace = {
    BUILT_IN_SPECS,
    sanitizePath,
    htmlToText,
    interpolateTemplate,
    createWorkspace,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptWorkspace;
  else globalThis.GPTScriptWorkspace = GPTScriptWorkspace;
})();
