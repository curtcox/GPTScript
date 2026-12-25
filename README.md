# GPTScript Online

Create, visualize, run, and share [GPTScript](https://docs.gptscript.ai/) (`.gpt`) scripts directly in your browser: [GPTScript Online](https://curtcox.github.io/GPTScript/) · [sample gallery](https://curtcox.github.io/GPTScript/gallery.html) · [browser guide](docs/index.md).

A static, build-free GitHub Pages app modeled on [PythonOnline](https://github.com/curtcox/PythonOnline) and powered by [Fragment Kit v0.12.1](https://github.com/curtcox/Tools-for-pages-with-state-in-URL-fragments). No backend server or shared API keys are required.

- **Ace editor with GPTScript syntax highlighting**, directive/`sys.*` autocomplete, draggable desktop divider, gutter diagnostics, and `Ctrl/Cmd+Enter` to run.
- **Zero-cost live Tool Graph & Inspector**: Every edit parses `.gpt` tool blocks (`---`), validates directives, `${param}` placeholders, references, and context cycles, and renders a zoomable SVG tool graph (click any node to jump to its source line).
- **Explicit LLM execution & interactive `Chat: true`**: Connect OpenAI, Anthropic, Gemini, OpenRouter, local Ollama/LM Studio, in-browser `wllama` GGUF models, or Paste Handoff through Fragment Kit AI. Opening links never triggers paid LLM calls automatically.
- **Virtual Workspace & Sandboxed `#!node`/`#!js` tools**: Bundled starter files support `sys.read`, `sys.write`, `sys.ls`, `sys.remove`, `sys.find`, `sys.stat`, `sys.time.now`, `sys.http.html2text`, `sys.prompt`, and `#!sys.echo`. Executable `#!node`/`#!js` blocks run in an opaque-origin Web Worker via the vendored HashBin SDK.
- **URL fragments, HashBin, QR & Local Library**: Complete scripts (source, starter arguments, workspace files, max steps) travel in `#v1.` URL fragments, shortened links, SVG/PNG QR codes (with built-in camera/image scanner), and HashBin CIDs. Save named scripts and explicit revision history in IndexedDB via Fragment Kit's Local Library.
- **Mobile friendly & Offline PWA**: Responsive `Code` / `Output` / `Inputs` tabs on narrow screens (`Split` view on desktop), compact shell, More drawer, and hash-verified offline service worker.

## Local development

```sh
npm ci
npm run serve
# Open http://localhost:8000/
```

The site needs no build step. Node is used for unit tests, static checks, gallery cover/preview generation, and Playwright browser tests:

```sh
npm test                    # Node unit tests (parser, graph, workspace, runtime, URL/SRI)
npm run docs                # Regenerate docs/*.html from docs/*.md
npm run examples            # Regenerate src/examples.js from examples/catalog.json and examples/*.gpt
npm run gallery:previews    # The same, then regenerate deterministic SVG previews
npm run gallery             # Regenerate gallery/covers/*.png via Playwright
npm run csp                 # Regenerate the CSP of index.html and gallery.html from fragment-kit.config.json
npm run offline             # Regenerate offline-assets.js hashes after any shipped asset change
npm run lint                # ESLint
npm run duplication         # jscpd: no copied code in src/ and scripts/
npm run check               # Both of these, JS syntax, previews, gallery, CSP, docs, offline hashes, Fragment Kit checks
npx playwright install chromium firefox webkit
npm run test:contracts      # Shared Fragment Kit v0.12.1 Playwright contract suite
npm run test:ai             # Ask AI paste handoff, ai-suite.json references, chooser & callback checks
FULL_GALLERY=1 npm run test:browser
```

## Shared URLs, HashBin & Registration

Supported URLs: `#v1.<lz-string>` (canonical), `#<cid>` (HashBin), `?example=<id>`, `?run=0`, plus legacy `#<encoded>`, `?compressed=`, and `?doc=` readers.

HashBin document envelope (`type: "gptscript"`, 5 MiB UTF-8 limit):

```json
{"format":"hashbin-diagram","version":1,"type":"gptscript","src":"Name: hello\nSay hello.","gptscript":{"input":"","files":{},"maxSteps":12}}
```

**HashBin registration:** `<meta name="hashbin-client-id" content="">` in `index.html` is intentionally left blank until the app is registered on [hashbin.org](https://hashbin.org/). Loading `#<cid>` links works immediately; once you register a public client ID (for return URL `https://gptscript.hashbin.page/` or `https://curtcox.github.io/GPTScript/`), set that meta tag and run `npm run offline`.

## Deployment

Pushes to `main` deploy the repository root through `.github/workflows/deploy.yml`, gated by `.github/workflows/test.yml` using the immutable `@v2` reusable workflows from `curtcox/Tools-for-pages-with-state-in-URL-fragments`.

To enable GitHub Pages: open **Settings → Pages → Source → GitHub Actions** in this repository.

## Credits & Licenses

GPTScript Online's own code is under the [MIT License](LICENSE). The code it includes keeps its own licenses.

Editor and interface lineage comes from GraphvizOnline and [PythonOnline](https://github.com/curtcox/PythonOnline). See [LICENSE-graphvizonline](LICENSE-graphvizonline), [LICENSE-svg-pan-zoom](LICENSE-svg-pan-zoom), [ace/LICENSE](ace/LICENSE), and [vendor/fragment-kit-v0.12.1/LICENSE](vendor/fragment-kit-v0.12.1/LICENSE). GPTScript Online is an unofficial community browser tool and is not affiliated with Acorn Labs / Obot AI.
