/* Opaque-origin HashBin SDK sandbox launcher for #!js / #!node GPTScript tool blocks. */
(() => {
  const DEFAULT_TIMEOUT_MS = 10000;

  const GPTScriptSandbox = {
    harness(fetchText = url => fetch(url).then(res => {
      if (!res.ok) throw new Error('Failed to load GPTScript JS sandbox harness.');
      return res.text();
    })) {
      this._harness ||= Promise.all(['src/gptscript-document.js?v=1', 'src/gptscript-js-worker.js?v=1'].map(url => fetchText(url)))
        .then(sources => sources.join('\n;\n'));
      this._harness.catch(() => { this._harness = null; });
      return this._harness;
    },

    runner(sdk, { timeoutMs = DEFAULT_TIMEOUT_MS, fetchText } = {}) {
      return async ({ code, args = {}, files = {}, signal } = {}) => {
        if (!sdk?.createSandbox) throw new Error('Execution sandbox SDK is unavailable.');
        if (signal?.aborted) throw signal.reason ?? new Error('Aborted.');
        const harness = await this.harness(fetchText);
        // Wrap user code inside the opaque worker source blob (never eval/new Function on parent).
        const workerSource = [
          harness,
          ';',
          'self.__bootUserTool(async function __gptscriptTool(process, args, console, workspace) {',
          String(code ?? ''),
          '\n});',
        ].join('\n');

        return new Promise((resolve, reject) => {
          let settled = false;
          const worker = sdk.createSandbox({ source: workerSource, origin: 'opaque' });
          const timer = setTimeout(() => {
            finish(new Error(`JavaScript tool timed out after ${Math.round(timeoutMs / 1000)}s.`));
          }, timeoutMs);

          function onAbort() {
            finish(signal?.reason ?? new Error('Execution stopped.'));
          }

          function finish(error, result) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            try { worker.terminate(); } catch {}
            if (error) reject(error);
            else resolve(result);
          }

          signal?.addEventListener('abort', onAbort, { once: true });

          worker.onerror = err => {
            finish(new Error(err?.message || 'JavaScript tool execution error.'));
          };

          worker.onmessage = event => {
            const msg = event.data;
            if (!msg) return;
            if (msg.type === 'ready') {
              worker.postMessage({ type: 'run', args, files });
            } else if (msg.type === 'done') {
              if (!msg.ok) finish(new Error(msg.error || 'JavaScript tool failed.'));
              else finish(null, { output: msg.output || '', stderr: msg.stderr || '', patches: msg.patches || [] });
            }
          };
        });
      };
    },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptSandbox;
  else globalThis.GPTScriptSandbox = GPTScriptSandbox;
})();
