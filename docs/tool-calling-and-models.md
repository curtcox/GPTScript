# Tool Calling & Models

GPTScript Online never embeds shared API keys and never auto-executes paid LLM calls when you open a shared or gallery link.

## Connecting a Model

Open **More ··· → AI Settings** to configure a model route:

- **Canonical origin (`gptscript.hashbin.page`)**: Uses the isolated credential host at `https://ai.hashbin.page/v0.4.0/` so API keys never enter the editor origin.
- **GitHub Pages recovery (`curtcox.github.io/GPTScript/`) & localhost**: Uses direct, session-only connections held strictly in memory (cleared on reload or disconnect).
- **Supported routes**: OpenAI, Anthropic, Gemini, OpenRouter (PKCE sign-in), local loopback servers (Ollama / LM Studio), in-browser local GGUF models (`wllama`), and **Paste Handoff**.

The same connection powers both **▶ Run** (executing `.gpt` scripts) and **Ask** / **Compare models** (proposing, reviewing, and undoing edits to your `.gpt` source).

## How Multi-Tool Execution Works

When a prompt tool declares `Tools:` or `Share Tools:`, the runtime injects a deterministic structured tool-calling protocol describing each tool's name, description, and parameter schema. This lets multi-tool `.gpt` workflows run consistently across every Fragment Kit AI route—including Anthropic, Gemini, OpenAI, OpenRouter, local Ollama, and browser `wllama` models.

Set **Max steps** in **Inputs & Workspace** (default `12`, range `1–50`) to bound tool-call loops, and use **■ Stop** at any time to abort in-flight requests and terminate sandboxed workers.

## Running Without an API Key

- **Tool Graph & Inspect** always update live on every edit for free.
- **`#!sys.echo` and `#!node` / `#!js`** entry tools run locally with zero LLM calls.
- **Copy assembled prompt** (in the Run & Chat or Inspect tabs) resolves `#!sys.echo` contexts and formats the exact system + user prompt to paste into any external chat interface.
