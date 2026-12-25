# Checks that would have caught the 2026-12-20 review findings

Design for ^review-tooling in [TASKS.md](../TASKS.md). Measured on 2026-12-24 by running each tool on `src/` as it was
before that day's fixes (commit d8689b4), then on the fixed code.

## What each finding needed

| Review finding | Found by | Not found by |
|---|---|---|
| Directive names in six places (parser, defaults, list and boolean handling, Ace, completions, Ask AI) | `tests/single-source.test.js` | jscpd, ESLint: the copies are short and differ in form |
| `sys.*` tools in three places | `tests/single-source.test.js`; ESLint `complexity` flags the if-chain (39) | jscpd |
| Tool relations in the parser, runtime and graph | `tests/single-source.test.js` | jscpd, ESLint |
| Step, file and path limits repeated | `tests/single-source.test.js`; ESLint `no-magic-numbers` flags 12, 50 and 64 | jscpd: the path rules differ by a few words |
| `examples/*.gpt` and `src/examples.js` both written by hand | `npm run examples -- --check` | All: they do not read `.gpt` files |
| Six cancel-and-apply sequences in `src/app.js` | ESLint `complexity` flags one, `openURL` (26) | jscpd: each cancelled a different subset, which was the defect |
| Errors told apart by their message | An ESLint rule in this repository | ESLint's own rules |
| "Loaded from HashBin." compared with a status | The same rule, by comparing with a sentence | A rule that only looks for `textContent`: the text was in a variable first |
| Engines and kit imports crossing module lines | ESLint `no-undef`, `no-restricted-imports` and a table of allowed modules | dependency-cruiser: engines reach each other through globals, not imports |

The main lesson: copies of a vocabulary look different from each other, so tools that look for similar text miss them.
A test that knows the vocabulary does not.

## Chosen

- **ESLint core** (`eslint`, `@eslint/js`, `globals`). `eslint-suppressions.json` is its own baseline: a new violation fails,
  and so does a suppression that is no longer needed, so the counts only go down.
- **jscpd.** It found five clones before the fixes, none of them a review finding, but one copy in `src/app.js` hid a real
  defect. The clones are fixed, so it runs with no baseline: any clone fails.
- **Rules of our own**, in `eslint.config.mjs`, for control flow on display text and for repeated literals.

## Not chosen

- **eslint-plugin-sonarjs**: 43 MB more to install, TypeScript included. Cognitive complexity flagged the functions that
  `complexity` did, `no-duplicate-string` is a few lines here, and the rest found nothing.
- **dependency-cruiser**: cannot see modules that talk through globals, and the import graph is small enough for lint rules.
- **knip** and TypeScript's checker: not tried; no review finding was about dead code or types.
