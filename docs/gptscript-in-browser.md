# GPTScript in the Browser

GPTScript Online implements a browser-native parser, static analyzer, SVG tool graph renderer, virtual workspace, and structured tool-calling runtime for `.gpt` files.

## Supported Directives

| Directive | Behavior in Browser |
|---|---|
| `Name`, `Description` | Identifies tools in the graph, inspector, and tool-calling schema |
| `Tools`, `Share Tools`, `Global Tools` | Declares callable sub-tools and `sys.*` tools (supports `as <alias>`) |
| `Context`, `Share Context` | Runs context tools first and prepends their output to the caller prompt |
| `Param` / `Args` | Declares typed prompt parameters and `${param}` interpolations |
| `Chat: true` | Starts an interactive multi-turn chat loop in the Run & Chat tab |
| `JSON Response: true` | Instructs the model to return strict JSON and validates the result |
| `Temperature`, `Max Tokens`, `Internal Prompt` | Passed to the runtime prompt and model call configuration |
| `Model Name`, `Global Model Name` | Displayed in the graph/inspector; mapped cleanly to your connected model |

## Built-In `sys.*` Tools & Virtual Workspace

Starter files added in **Inputs & Workspace** are cloned into an isolated in-memory workspace on each run:

- `sys.read`, `sys.write`, `sys.ls`, `sys.remove`, `sys.find`, `sys.stat`
- `sys.time.now` (current UTC ISO-8601 timestamp)
- `sys.http.html2text` (fetches public `https://` URLs permitted by browser CORS and strips HTML safely)
- `sys.prompt` (pauses and renders an inline prompt input inside the execution trace)

## Executable `#!` Tools

- `#!sys.echo`: Interpolates `${param}` variables and returns text immediately with zero LLM calls.
- `#!node` / `#!js` / `#!/usr/bin/env node`: Executes inside an **opaque-origin Web Worker** launched through the vendored HashBin SDK (`createSandbox({ origin: 'opaque' })`). Storage APIs (`indexedDB`, `caches`, `navigator.storage`) and nested workers are removed before user code runs. Tools receive `process.env`, `args`, `console`, and virtual `workspace` helpers, with a 10-second timeout.
- Shell and Python shebangs (`#!bash`, `#!python3`), `sys.exec`, `Credentials`, and remote `github.com/...` tool imports require the local Go CLI. Use **Download → `script.gpt`** and copy the command from the **Inspect** tab to run them locally.
