# GPTScript Online: work

The work list for this repository, in [Tasklines](https://github.com/curtcox/todo/blob/v0.2.0/docs/formats/tasklines.md):
the only record of what is done and what is left. Agents: see "Work tracking" in [AGENTS.md](AGENTS.md).

Published at https://curtcox.github.io/GPTScript/. This list started on 2026-12-12 with no earlier
work record; its first tasks are proposals drawn from AGENTS.md and the rest of the fleet.

- @curt Owner can:decide,review,release,secrets,ops,legal
- @claude Coding agent can:js,css,html,tests,docs
- @hashbin HashBin, where apps are registered
- @fragmentkit Fragment Kit, in ../Tools-for-pages-with-state-in-URL-fragments

## Open

- [x] Static IDE: editor, tool graph, explicit LLM runs, sandboxed JS tools, sharing, HashBin, library, offline ^ide done:2026-11-30
- [ ] HashBin client ID in `index.html`, then `npm run offline` and a live save test ^hashbin-client-id
  - [ ] Register GPTScript Online on HashBin for `https://gptscript.hashbin.page/`, and give the public client ID ^register-hashbin who:claude
    Owner 2026-12-31 (asked in session): agents may do this, including the production secret and the deploy it needs, with the owner approving each key or setting at devicebasedauth.org. Use hashbin.org scripts/register-app.mjs with a key that has apps:register for the origin https://gptscript.hashbin.page, asked for through DBA.
- [x] Move from Fragment Kit v0.5.0 to v0.8.1, the version the rest of the fleet pins ^kit-0.8.1 done:2026-12-24
  The app has pinned Fragment Kit v0.12.1 since 2026-12-23 (d8689b4), past v0.8.1. The unused vendor/fragment-kit-v0.5.0 folder was deleted on 2026-12-24 with Curt's approval.
- [x] Audit against PRINCIPLES.md and declare the deviations in AGENTS.md, as the fleet audit of 2026-12-09 did for the other apps ^principles-audit who:claude done:2026-12-24
  - [x] Fix the DRY and module-barrier findings of the 2026-12-20 architecture review ^dry-fixes done:2026-12-24
    - [x] One declarative GPTScript language spec module that every other copy reads ^lang-spec done:2026-12-24
      - [x] Directive table (name, aliases, value type, default, validator) feeding the parser defaults, list/boolean handling, Ace highlighting, autocomplete and the Ask AI description ^lang-directives who:claude done:2026-12-24
        src/gptscript-language.js DIRECTIVES; parser, Ace mode, completions and Ask AI read it. 12,000 random scripts parse and draw as before (compared with the previous parser).
      - [x] sys.* tool table (params, argument aliases, handler, browser support) replacing the parser's two sets and the workspace if-chain ^lang-sys-tools who:claude done:2026-12-24
        src/gptscript-language.js SYS_TOOLS holds params, aliases, defaults and the browser handler; a model is now told sys.echo takes text.
      - [x] Tool-reference relations (tools, context, share tools, share context, agents) named once, used by parser, runtime and graph ^lang-relations who:claude done:2026-12-24
        Relations are fields of DIRECTIVES; the parser, runtime and graph loop over RELATIONS.
      tests/language.test.js
    - [x] One source for document limits: max-steps range and default, the 64-file cap, a single path sanitizer, sample documents built through type.normalize ^doc-limits who:claude done:2026-12-24
      src/gptscript-document.js; the app, workspace, runtime and JS tool worker share it, samples go through sampleDocument. Adding a 65th file is now refused with a message.
    - [x] Generate src/examples.js from examples/*.gpt instead of keeping two hand-written copies ^examples-generated who:claude done:2026-12-24
      npm run examples writes src/examples.js from examples/catalog.json and examples/*.gpt; npm run check fails if it is stale.
    - [x] Replace app.js's six cancel-and-apply sequences and loose state flags with one document-transition function; do it with or after the Fragment Kit v0.8.1 move ^doc-transition who:claude done:2026-12-24
      Should wait on ^kit-0.8.1, but after: can't name it: tasklines rejects dots in task names, so this note stands in for the dependency.
      app.js leaveDocument then showDocument, for all six ways to open a document. This also ends the old script's chat and clears a failed link's error when a draft or library revision is opened (tests/browser/all.cjs).
    - [x] Typed error codes and load results in place of matching on message text (app.js needsModel regex, the 'Loaded from HashBin.' status comparison) ^typed-errors who:claude done:2026-12-24
      Runtime failures while asking the model carry needs: 'model'; HashBinPanel.load() in fragment-config.mjs returns { opened, message }. The kit's own errors are untyped, so they are typed by where they happen.
    - [x] AGENTS.md rule that language vocabulary and document limits live only in their spec modules, with a test that fails on a second definition ^single-source-rule after:lang-spec,doc-limits who:claude done:2026-12-24
      tests/single-source.test.js. Run on the code before 2026-12-24 it flags the copies in 9 files; it also found the inspector's own labels, now read from the table.
    All parts done 2026-12-24.
  AGENTS.md 'Ecosystem principles' links PRINCIPLES.md and declares four deviations, each with a task. Fixed on the way: unknown document settings are refused instead of dropped (§7.2), the draft backup reads its origins from the config (§3.2.1), and the gallery no longer allows scripts from hashbin.org.
- [x] Identify and add tools to the build and release checks that would have flagged the 2026-12-20 review findings ^review-tooling done:2026-12-24
  - [x] Survey candidate tools for a build-free repo (jscpd, ESLint core and sonarjs rules, dependency-cruiser, others) and record which review finding each would have caught, in todo/review-tooling.md ^tooling-survey who:claude done:2026-12-24
    todo/review-tooling.md: ESLint core with two rules of our own, and jscpd. sonarjs and dependency-cruiser were measured and left out.
  - [x] Duplicate-code detection in npm run check, with a baseline that only goes down ^check-duplication after:tooling-survey who:claude done:2026-12-24
    jscpd in npm run check. The clones in src/ are gone, so there is no baseline: any clone in src/ or scripts/ fails.
  - [x] Lint for size, complexity, magic numbers and repeated literals in src/, with a baseline that only goes down ^check-lint after:tooling-survey who:claude done:2026-12-24
    eslint.config.mjs; eslint-suppressions.json is the baseline. It counts findings per file, so a function already listed can still grow.
  - [x] Lint rule forbidding control flow on display text: comparisons with textContent and regex tests of error messages ^check-text-control after:tooling-survey who:claude done:2026-12-24
    local/no-text-control in eslint.config.mjs, tried on the review's own examples in tests/lint.test.js.
  - [x] Module-boundary rules: engines never import app or UI code, and only fragment-config imports the vendored kit ^check-boundaries after:tooling-survey who:claude done:2026-12-24
    ENGINES table and no-restricted-imports in eslint.config.mjs; the kit is imported by src/kit.mjs and kit-ai.mjs rather than fragment-config, so the gallery and offline pages do not load the app's config.
  - [x] Run the new checks in CI and before release through npm run check, and document them in AGENTS.md Maintenance & Verification ^check-ci after:check-duplication,check-lint,check-text-control,check-boundaries who:claude done:2026-12-24
    CI's unit job runs npm run check, and deploy needs it. AGENTS.md Maintenance 6.
  All parts done 2026-12-24.
- [x] Global Tools references are not checked by the parser or drawn in the graph, though the runtime offers them: give the directive a relation ^global-tools-relation who:claude done:2026-12-24
  Global Tools has a relation (kind global-tool, gives global), so its references are checked and drawn; tests/graph.test.js. An undefined one is now an error, as in Tools.
- [x] Shorten the functions listed in eslint-suppressions.json, starting with invokeTool, appendEvent, parseGPTScript and renderToolGraph ^shrink-suppressions who:claude done:2026-12-24
  No suppressions left, eslint-suppressions.json removed. Engines: identical to the old ones over 12,008 scripts and 8,000 scripted-model runs. app.js went from 741 lines to under 400, in eleven modules, checked by the full browser suites.
- [x] Add a LICENSE file with the MIT License for this app's own code (PRINCIPLES.md §2.1) ^add-license needs:legal who:curt,claude done:2026-12-24
  LICENSE is the MIT text the sibling apps use. Curt approved it on 2026-12-24 and asked Claude to add it, so --force was used to take over the task. Deviation removed from AGENTS.md.
- [ ] Decide whether #!node / #!js tools may use the network after Run: block it in src/gptscript-js-worker.js, or say before Run where data can go (PRINCIPLES.md §5.4) ^sandbox-network needs:decide who:curt start:2027-03-27
  Tested 2026-12-24 in Chromium: a tool's fetch POST reached a server on 127.0.0.1. Keys are not in the worker; the script's inputs and files are.
  2026-12-24: Curt chose to leave it for now; it stays declared as a deviation in AGENTS.md.
  Put off by the owner, as noted above. No date was named, so this returns for a look on 2027-03-27
- [x] Generate the CSP in index.html and gallery.html from fragment-kit.config.json (PRINCIPLES.md §3.2.1) ^csp-from-config who:claude done:2026-12-24
  scripts/render-csp.mjs (npm run csp) writes both pages' policy from fragment-kit.config.json, and npm run check fails if one is stale. Same policies as before; tests/csp.test.js, and a copy with another AI host framed only that host. Deviation removed from AGENTS.md.
- [ ] Serve .well-known/256t-app.json once the kit's registry has entries (PRINCIPLES.md §7.9.1) ^app-manifest

## Diagnostics

- [x] Fragment Kit releases "Report a problem" (its ^diag-kit) ^diag-ready who:fragmentkit #external done:2026-12-27
  Fragment Kit v0.12.0 is released (2026-12-23) with it
  Finished in Tools-for-pages-with-state-in-URL-fragments as ^diag-kit on 2026-12-23 (tasklines audit --fix)
- [x] "Report a problem": send a diagnostic log through SubEtha ^diagnostics needs:tests who:claude after:diag-ready done:2026-12-23
  Owner decisions 2026-12-22. An app sends a log only when the person agrees: they press "Report a problem", or accept the offer made after an error. They see exactly what will be sent first. Tokens, keys and message contents are always removed. Reports are encrypted on the sender's device; only the topic's owner, and agents the owner gives a read-only key, can read them. Everyone can report, signed in or not. An unpaid user can send 5 reports an hour and 20 a day from one device; a report sent in parts counts once.
  Take it from the pinned Fragment Kit release, set this app's topic in its configuration (none in a fork until its owner sets one), and record this app's own steps and errors. Leave out the script and its input unless the person adds them. Test that reporting works signed out, that planted secrets are removed, and that nothing is sent without agreement. Disclose it where the app says what it sends.
  Claimed with --force: ^diag-ready is external and stays open here, but Fragment Kit v0.12.0 is released
  Fragment Kit v0.12.0's report with this app's steps and errors; docs/problem-reports.md says what is sent. In Chromium: unit 16/16, contracts 84 passed (problem reports ran on desktop and phone), and tests/browser/problem-reports.cjs opens a sealed report sent signed out and finds no script, input, file name, key or address in it. Off until the owner makes a topic (subetha reports init @you/gptscript-reports) and sets feedback.problemReports in fragment-kit.config.json.
  Now on Fragment Kit v0.12.1: an error's message is left out of a report when the open document cannot be read.
