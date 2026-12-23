# GPTScript Online

Write, visualize, execute, and share [GPTScript](https://docs.gptscript.ai/) (`.gpt`) scripts directly in your browser.

- **Instant Tool Graph**: Every edit parses your `.gpt` file, validates tool references, parameters, and context cycles, and renders an interactive SVG graph—with zero LLM cost.
- **Explicit Run & Interactive Chat**: Connect any model through Fragment Kit AI settings, or run `#!sys.echo` and sandboxed `#!node`/`#!js` tools locally. Scripts with `Chat: true` open an interactive multi-turn conversation.
- **Share Anywhere**: Script source, starter input arguments, virtual workspace files, and step limits travel together in `#v1.` URL fragments, QR codes (encode and camera/image scan), shortened links, and [HashBin](https://hashbin.org/) CIDs.
- **Local Library & Offline PWA**: Save named scripts with explicit revision history in IndexedDB, export/import library catalogs, and work offline.

## Guides

- [GPTScript in the Browser](gptscript-in-browser.md) — supported directives, virtual workspace `sys.*` tools, `#!node`/`#!js` opaque sandbox, and CLI differences.
- [Tool Calling & Models](tool-calling-and-models.md) — connecting OpenAI, Anthropic, Gemini, OpenRouter, local Ollama/LM Studio, browser `wllama`, or Paste Handoff.
- [Sharing, HashBin & Local Library](sharing-and-hashbin.md) — URL fragments, QR codes, HashBin CIDs, drafts, and revision history.
- [Report a Problem](problem-reports.md) — what a report holds, who reads it, and that nothing is sent until you choose to send it.

## External References

- [Official GPTScript Documentation](https://docs.gptscript.ai/)
- [GPT File Reference](https://docs.gptscript.ai/reference/gpt-file-reference)
- [Sample Gallery](../gallery.html)
