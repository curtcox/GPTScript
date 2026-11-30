# GPTScript Online

Static, build-free GitHub Pages browser IDE for [GPTScript](https://docs.gptscript.ai/) (`.gpt`) scripts, built on Fragment Kit v0.5.0 (`vendor/fragment-kit-v0.5.0`).

## Contracts

- **No bundler, no backend, no embedded API keys.** App engine scripts (`src/gptscript-*.js`, `src/examples.js`, `src/export.js`, `src/output-view.js`) expose globals in browsers and CommonJS exports in Node; orchestration uses native ES modules.
- **Zero-cost live analysis, explicit LLM execution.** Edits debounce 250 ms to re-parse, update Ace gutter annotations, and render the escaped SVG Tool Graph. Opening URLs or accepting Ask AI edits never triggers paid LLM calls automatically.
- **Opaque JS tool sandbox.** `#!node` / `#!js` tool blocks execute only inside `sdk.createSandbox({ origin: 'opaque' })` (`src/gptscript-sandbox.js` + `src/gptscript-js-worker.js`), which strips `caches`, `indexedDB`, `importScripts`, `Worker`, `SharedWorker`, and `navigator.storage` before user code runs. Never execute user tool code in the editor origin and never use `eval()` or `new Function()` in `src/`.
- **Safe rendering & CSP.** Model outputs, tool results, and diagnostics use `textContent` / DOM nodes (never raw `innerHTML`). SVG graphs escape all text and validate numeric coordinates. Keep `sandboxBootstrapHash` in `fragment-kit.config.json` and `index.html` CSP in sync with `vendor/fragment-kit-v0.5.0/vendor/hashbin-sdk-v0.4.0.mjs`.
- **Document envelope.** `format: "hashbin-diagram"`, `version: 1`, `type: "gptscript"`, `src`, `gptscript: { input, files, maxSteps }`. Storage keys use the `gptscriptonline:` prefix; caches use `gptscriptonline-`. `src/offline-extras.js` preserves `gptscriptonline-ai-models-*` caches across service worker updates.
- **Dual deployment config.** `fragment-kit.config.json` configures `https://gptscript.hashbin.page/` with the `https://ai.hashbin.page/v0.4.0/` AI host and `https://curtcox.github.io/GPTScript/` (plus localhost) with `direct` session-only connections. Leave `hashbin-client-id` blank in `index.html` until registered; never invent a client ID.
- **Fragment Kit immutability.** Keep `vendor/fragment-kit-v0.5.0/` unmodified. Reusable GitHub Actions workflows stay pinned at `@v2`.

## Maintenance & Verification

1. Keep `examples/*.gpt` and `src/examples.js` identical (`npm run gallery:previews` enforces sync and regenerates `gallery/previews/*.svg`).
2. After editing `docs/*.md`, run `npm run docs`.
3. After changing samples or graph layout, run `npm run gallery:previews && npm run gallery`.
4. After changing any shipped file, run `npm run offline`, then `npm run check`.
5. Run full test suites: `npm test`, `npm run check`, `npm run test:contracts`, `npm run test:ai`, and `FULL_GALLERY=1 npm run test:browser`.
