# GPTScript Online

Static, build-free GitHub Pages browser IDE for [GPTScript](https://docs.gptscript.ai/) (`.gpt`) scripts, built on Fragment Kit v0.12.1 (`vendor/fragment-kit-v0.12.1`).

## Contracts

- **No bundler, no backend, no embedded API keys.** App engine scripts (`src/gptscript-*.js`, `src/examples.js`, `src/export.js`, `src/output-view.js`) expose globals in browsers and CommonJS exports in Node; orchestration uses native ES modules.
- **Zero-cost live analysis, explicit LLM execution.** Edits debounce 250 ms to re-parse, update Ace gutter annotations, and render the escaped SVG Tool Graph. Opening URLs or accepting Ask AI edits never triggers paid LLM calls automatically.
- **Opaque JS tool sandbox.** `#!node` / `#!js` tool blocks execute only inside `sdk.createSandbox({ origin: 'opaque' })` (`src/gptscript-sandbox.js` + `src/gptscript-js-worker.js`), which strips `caches`, `indexedDB`, `importScripts`, `Worker`, `SharedWorker`, and `navigator.storage` before user code runs. Never execute user tool code in the editor origin and never use `eval()` or `new Function()` in `src/`.
- **Safe rendering & CSP.** Model outputs, tool results, and diagnostics use `textContent` / DOM nodes (never raw `innerHTML`). SVG graphs escape all text and validate numeric coordinates. The CSP of `index.html` and `gallery.html` is generated from `fragment-kit.config.json` by `scripts/render-csp.mjs`: never edit it in the pages. Keep the config's `sandboxBootstrapHash` in sync with `vendor/fragment-kit-v0.12.1/vendor/hashbin-sdk-v0.4.0.mjs`.
- **Document envelope.** `format: "hashbin-diagram"`, `version: 1`, `type: "gptscript"`, `src`, `gptscript: { input, files, maxSteps }`. Storage keys use the `gptscriptonline:` prefix; caches use `gptscriptonline-`. `src/offline-extras.js` preserves `gptscriptonline-ai-models-*` caches across service worker updates.
- **One definition each.** Directives, tool relations, `sys.*` tools and shebangs are defined only in `src/gptscript-language.js`; step, file and path limits only in `src/gptscript-document.js`. Add a directive or tool by adding a table entry, and read the tables everywhere else. `tests/single-source.test.js` fails on a second definition.
- **Module boundaries.** Only `src/kit.mjs` and `src/kit-ai.mjs` import the vendored kit. The `src/gptscript-*.js` engines read only the engines listed for them in `ENGINES` in `eslint.config.mjs`, never the page or the app.
- **Text is for people.** Never decide by comparing a message, `textContent` or a sentence: use a code, a flag or a returned result.
- **Page modules.** `src/app.js` holds the current document and connects the parts of the page. Each part is a module that is given callbacks and never imports `app.js`: `inputs`, `runner`, `layout`, `downloads`, `sharing`, `library`, `navigation`, `code-editor`, `page-shell`, `run-models`.
- **One way to open a document.** Every path in `src/app.js` that puts another document in the editor calls `leaveDocument`, then `showDocument`.
- **Dual deployment config.** `fragment-kit.config.json` configures `https://gptscript.hashbin.page/` with the `https://ai.hashbin.page/v0.4.0/` AI host and `https://curtcox.github.io/GPTScript/` (plus localhost) with `direct` session-only connections. Leave `hashbin-client-id` blank in `index.html` until registered; never invent a client ID.
- **Fragment Kit immutability.** Keep `vendor/fragment-kit-v0.12.1/` unmodified. Reusable GitHub Actions workflows stay pinned at `@v2`.

## Ecosystem principles

This repository is part of the 256t ecosystem and follows
[PRINCIPLES.md](https://github.com/curtcox/Tools-for-pages-with-state-in-URL-fragments/blob/main/PRINCIPLES.md).
Where these instructions and the principles disagree, the principles win unless a deviation below
says otherwise. Do not add an undeclared deviation: if a task needs one, ask the owner, and record
it here once approved (PRINCIPLES.md §13).

### Deviations

From the first audit, on 2026-12-24. Each entry is backed by evidence in this repository. Remove an entry when it is fixed.

- **§5.4** After Run, a `#!node` / `#!js` tool can send data to any `https:` host and to services on the reader's own
  computer: its worker keeps `fetch` and `WebSocket`, and inherits `connect-src https: http://localhost:*
  http://127.0.0.1:*` from `index.html`. Opening a link runs nothing, and keys never reach the worker, but the script's
  inputs and files do. Plan: the owner decides whether to block the network there or to disclose it before Run.
  Task: `^sandbox-network`.
- **§7.9.1** No `.well-known/256t-app.json` is served (a SHOULD that no app meets yet). Plan: add it once the kit's
  registry has entries. Task: `^app-manifest`.

§5.5, §6 and §11.3 to §11.6 are met by Fragment Kit, which this app calls without its own copies; they were checked by
reading the calls, not by testing the kit. §7.6 does not apply: the app converts no documents.

## Maintenance & Verification

1. Samples live in `examples/*.gpt`, with their titles, tags, inputs and files in `examples/catalog.json`. `src/examples.js` is generated from them: run `npm run examples`, never edit it.
2. After editing `docs/*.md`, run `npm run docs`.
3. After changing samples or graph layout, run `npm run gallery:previews && npm run gallery`.
4. After changing the AI hosts or `sandboxBootstrapHash` in `fragment-kit.config.json`, or the policy in `scripts/render-csp.mjs`, run `npm run csp`.
5. After changing any shipped file, run `npm run offline`, then `npm run check`.
6. `npm run check` also runs ESLint (`npm run lint`) and jscpd (`npm run duplication`, no clones allowed), here, in CI and so before every release. Nothing is suppressed, so fix the code. Why these tools: [todo/review-tooling.md](todo/review-tooling.md).
7. Run full test suites: `npm test`, `npm run check`, `npm run test:contracts`, `npm run test:ai`, and `FULL_GALLERY=1 npm run test:browser`.

## Work tracking

Work is tracked in [TASKS.md](TASKS.md), a
[Tasklines](https://github.com/curtcox/todo/blob/v0.2.0/docs/formats/tasklines.md) list:
the record of what is done, in progress and left.
todospace.org holds its unfinished tasks too, in the queue `gptscript` of the
owner's organization, and gives them out; a sync copies changes each way.
Plans in `todo/` hold the design; their tasks link to them.
Run the command line as `npx tasklines` (below as `tl`).
Use it instead of editing the list by hand when it can make the change: its edits are read back and refused if anything else would change.

The owner's machine has todospace's command line signed in as `../todospace-instance/ts` (below as
`ts`; `ts help OPERATION` shows its flags).

1. See that nobody here holds a task: `ts leases`. Sessions on one machine share a sign-in, and it
   holds one task at a time. Then take one, offering only what an agent can do:
   `ts ask --queues gptscript --input '{"status":{"capabilities":["js","tests","docs"]}}'`.
   `tl show REF` explains a task, and `tl next --who claude` (a hook prints it) lists what there is.
   Don't claim it with `tl start`: the sync marks it in progress.
2. Send `ts heartbeat` at least every 20 minutes while you work. Give back what has to wait, or
   needs the owner, with `ts release --reason "…"`, and don't ask again in that session: it may be
   given to you again.
3. Add a note for the next session only when there is something it needs:
   `tl note REF "…"`, one line.
4. Finish with evidence: commit the work, naming the task's `^id` in the message, then
   `ts report_done` with that commit and a short note. The note goes into TASKS.md, which is public.
5. Sync before you push: `ts sync "$PWD/TASKS.md" --queue gptscript`. Look at the diff, and commit TASKS.md with
   `TASKS.md.sync.json`. It exits with 1 while it lists tasks it can't send; that is no failure.
   When both sides changed something, ask the owner rather than choose with `--prefer`.
6. New work found along the way: `tl add "Title" [fields]`, with `after:` or `needs:` if it
   waits on something; the sync sends it. Don't start it unless asked.

Without that sign-in, when todospace.org can't be reached, or for a task the sync lists as not
reported, work from the list alone: `tl start REF --who claude`, committed on its own, then
`tl done REF --note "…"` in the commit with the work, or `tl release REF --who claude --note "…"`.
Say that it is still to be synced.

- When the owner answers a decision task in a session, tick it and quote the answer. "Not now"
  is an answer too: `tl defer REF --until DATE`, or `--after NAME` for what it waits for.
- `[/]` means someone is working on it now. When work stops, release it and say what is left.
- Put notes in single quotes, or the shell replaces `$` and backquotes.
- Never finish a task assigned to someone else, or tagged `#external`, in either place; add a note
  instead. Tasks needing secrets, dashboards, payment or legal decisions are
  `who:curt`: prepare what can be prepared in code, then say what is left.
- Never use `--force` to get past a refusal without saying why in a note.
- Steps within one session stay in the session's own todo list, not here.
- Never put secrets in the list. Name what is needed: `needs:"npm token"`.
- CI runs `tl check --strict`, so the list must stay free of warnings.
