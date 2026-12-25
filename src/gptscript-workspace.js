/* Virtual in-memory workspace and built-in GPTScript sys.* tools for browser execution.
 * Pure JS, zero dependencies. Works in browsers (global GPTScriptWorkspace) and Node (CommonJS). */
(() => {
  const Language = typeof module !== 'undefined' && module.exports ? require('./gptscript-language.js') : globalThis.GPTScriptLanguage;
  const Limits = typeof module !== 'undefined' && module.exports ? require('./gptscript-document.js') : globalThis.GPTScriptDocument;
  const { sanitizePath, trimPath, MAX_FILES, MAX_FILE_KIB } = Limits;

  const MAX_FILE_BYTES = MAX_FILE_KIB * 1024;
  const MAX_HTTP_KIB = 512;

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
    return String(template ?? '').replace(Language.PLACEHOLDER, (full, name) => {
      if (Object.hasOwn(args, name)) return String(args[name] ?? '');
      if (lowerMap.has(name.toLowerCase())) return lowerMap.get(name.toLowerCase());
      return '';
    });
  }

  /** The address of a page a script may read: https, or this computer while developing. */
  function publicUrl(raw) {
    let url;
    try {
      url = new URL(String(raw ?? '').trim());
    } catch {
      throw new Error(`Invalid URL for sys.http.html2text: "${raw}".`);
    }
    const isLoopback = url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
    if (url.protocol === 'https:' || isLoopback) return url.href;
    throw new Error('sys.http.html2text only allows https:// URLs (or loopback http:// during local development).');
  }

  async function fetchAsText(fetchImpl, rawUrl, signal) {
    if (!fetchImpl) throw new Error('Network fetch is unavailable in this environment.');
    const href = publicUrl(rawUrl);
    let response;
    try {
      response = await fetchImpl(href, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new Error(`Failed to fetch ${href} (the target site may block browser CORS requests).`, { cause: err });
    }
    if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${href}.`);
    const text = (await response.text()).slice(0, MAX_HTTP_KIB * 1024);
    const isHtml = /html/i.test(response.headers?.get?.('content-type') || '') || /<html|<body|<p\b/i.test(text);
    return isHtml ? htmlToText(text) : text.trim();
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

    /** The clean path of a file that must be there. */
    function existing(rawPath) {
      const p = sanitizePath(rawPath);
      if (!files.has(p)) throw new Error(`File not found in virtual workspace: ${p}`);
      return p;
    }

    const read = rawPath => files.get(existing(rawPath));

    function write(rawPath, content) {
      const p = sanitizePath(rawPath);
      const text = String(content ?? '');
      if (utf8Bytes(text) > MAX_FILE_BYTES) throw new Error(`File "${p}" exceeds the ${MAX_FILE_KIB} KiB virtual workspace limit.`);
      if (!files.has(p) && files.size >= MAX_FILES) throw new Error(`Virtual workspace reached maximum of ${MAX_FILES} files.`);
      const previous = files.has(p) ? files.get(p) : null;
      files.set(p, text);
      onChange?.({ action: 'write', path: p, previous, content: text });
      return `Wrote ${utf8Bytes(text)} bytes to ${p}`;
    }

    function remove(rawPath) {
      const p = existing(rawPath);
      const previous = files.get(p);
      files.delete(p);
      onChange?.({ action: 'remove', path: p, previous, content: null });
      return `Removed ${p}`;
    }

    /** The workspace's file names in a directory, or all of them, in order. */
    function namesIn(dir) {
      const prefix = trimPath(String(dir ?? '').trim());
      return [...files.keys()].filter(name => !prefix || name === prefix || name.startsWith(prefix + '/')).sort();
    }

    const ls = dir => namesIn(dir).join('\n') || '(workspace is empty)';

    function find(pattern, dir) {
      const re = globToRegex(pattern || '*');
      return namesIn(dir).filter(name => re.test(name)).join('\n') || '(no matching files)';
    }

    function stat(rawPath) {
      const p = existing(rawPath);
      const text = files.get(p);
      const lines = text ? text.split('\n').length : 0;
      return JSON.stringify({ path: p, bytes: utf8Bytes(text), lines });
    }

    async function promptUser({ message }, signal) {
      if (promptQueue.length) return promptQueue.shift();
      if (onPrompt) return String(await onPrompt({ message, signal }));
      throw new Error(`sys.prompt requested input ("${message}"), but no interactive handler or input lines were provided.`);
    }

    function applyPatches(patches = []) {
      for (const patch of patches) {
        if (patch.action === 'write') write(patch.path, patch.content);
        else if (patch.action === 'remove') remove(patch.path);
      }
    }

    const host = {
      read, write, ls, remove, find, stat, promptUser,
      httpHtml2Text: (url, signal) => fetchAsText(fetchImpl, url, signal),
      now: options.now || (() => new Date()),
    };

    async function callSysTool(name, args = {}, { signal } = {}) {
      const tool = Language.findSysTool(name);
      if (!tool?.run) throw new Error(`"${name}" requires the local GPTScript CLI and is not available in the browser sandbox.`);
      return tool.run(host, Language.sysToolArgs(tool, args), { signal });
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
    htmlToText,
    interpolateTemplate,
    createWorkspace,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptWorkspace;
  else globalThis.GPTScriptWorkspace = GPTScriptWorkspace;
})();
