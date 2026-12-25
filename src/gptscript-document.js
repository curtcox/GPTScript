/* The limits of a GPTScript document: tool-loop steps, workspace files and their paths.
 * Zero dependencies. Sets the global GPTScriptDocument everywhere, because fragment-config.mjs imports it both in
 * browsers and in Node, and also exports it in Node (CommonJS). It runs in the JS tool worker too. */
(() => {
  const MAX_STEPS = Object.freeze({ min: 1, max: 50, default: 12 });
  const MAX_FILES = 64;
  const MAX_FILE_KIB = 512;
  const MAX_PATH_LENGTH = 200;

  const clampSteps = steps => Math.max(MAX_STEPS.min, Math.min(MAX_STEPS.max, Math.round(steps)));

  /** A path with / separators and without a leading ./ or outer slashes. It may still be invalid. */
  const trimPath = raw => String(raw ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');

  /** The one spelling of a workspace file's path. Throws if it is not a relative path inside the workspace. */
  function sanitizePath(raw) {
    if (typeof raw !== 'string') throw new Error('File path must be a string.');
    const clean = trimPath(raw);
    if (!clean || clean.length > MAX_PATH_LENGTH || clean.includes('\0')) throw new Error(`Invalid file path: "${raw}".`);
    if (clean.split('/').some(part => !part || part === '.' || part === '..')) throw new Error(`Path cannot traverse directories: "${raw}".`);
    return clean;
  }

  const GPTScriptDocument = { MAX_STEPS, MAX_FILES, MAX_FILE_KIB, clampSteps, trimPath, sanitizePath };

  globalThis.GPTScriptDocument = GPTScriptDocument;
  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptDocument;
})();
