/* Opaque worker harness for sandboxed #!js / #!node GPTScript tool blocks.
 * Runs inside HashBin SDK createSandbox({ origin: 'opaque' }); never in the editor origin. */
(() => {
  // src/gptscript-document.js, loaded ahead of this file by src/gptscript-sandbox.js.
  const { sanitizePath } = self.GPTScriptDocument;

  // Remove storage and nested-worker APIs before any user code executes.
  function disableApi(target, name) {
    try {
      Object.defineProperty(target, name, {
        configurable: false,
        enumerable: false,
        get() { return undefined; },
        set() {},
      });
    } catch {
      try { target[name] = undefined; } catch {}
    }
  }
  const prototypes = [self, Object.getPrototypeOf(self), Object.getPrototypeOf(Object.getPrototypeOf(self))].filter(Boolean);
  for (const target of prototypes) {
    for (const api of ['caches', 'indexedDB', 'importScripts', 'Worker', 'SharedWorker', 'navigator']) {
      if (api === 'navigator') continue;
      disableApi(target, api);
    }
  }
  if (self.navigator) disableApi(self.navigator, 'storage');

  function formatArg(value) {
    if (typeof value === 'string') return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  }

  self.__bootUserTool = function bootUserTool(userFn) {
    self.onmessage = async event => {
      const msg = event.data;
      if (!msg || msg.type !== 'run') return;
      const stdout = [];
      const stderr = [];
      const patches = [];
      const files = new Map(Object.entries(msg.files || {}));

      const env = {};
      for (const [k, v] of Object.entries(msg.args || {})) {
        env[k] = String(v ?? '');
        env[k.toUpperCase()] = String(v ?? '');
      }
      const processObj = Object.freeze({ env: Object.freeze(env), argv: ['node', 'tool.js'] });
      const argsObj = Object.freeze({ ...(msg.args || {}) });

      const consoleObj = Object.freeze({
        log: (...items) => stdout.push(items.map(formatArg).join(' ')),
        info: (...items) => stdout.push(items.map(formatArg).join(' ')),
        warn: (...items) => stderr.push(items.map(formatArg).join(' ')),
        error: (...items) => stderr.push(items.map(formatArg).join(' ')),
      });

      const workspaceObj = Object.freeze({
        read(path) {
          const clean = sanitizePath(path);
          if (!files.has(clean)) throw new Error('File not found: ' + clean);
          return files.get(clean);
        },
        write(path, content) {
          const clean = sanitizePath(path);
          const text = String(content ?? '');
          files.set(clean, text);
          patches.push({ action: 'write', path: clean, content: text });
        },
        remove(path) {
          const clean = sanitizePath(path);
          files.delete(clean);
          patches.push({ action: 'remove', path: clean });
        },
        ls() { return [...files.keys()].sort(); },
      });

      try {
        const returned = await userFn(processObj, argsObj, consoleObj, workspaceObj);
        if (returned !== undefined && stdout.length === 0) stdout.push(formatArg(returned));
        self.postMessage({
          type: 'done',
          ok: true,
          output: stdout.join('\n'),
          stderr: stderr.join('\n'),
          patches,
        });
      } catch (err) {
        self.postMessage({
          type: 'done',
          ok: false,
          error: err && err.message ? String(err.message) : String(err),
          output: stdout.join('\n'),
          stderr: stderr.join('\n'),
          patches,
        });
      }
    };
    self.postMessage({ type: 'ready' });
  };
})();
