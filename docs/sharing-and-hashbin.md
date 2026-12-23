# Sharing, HashBin & Local Library

GPTScript Online uses [Fragment Kit v0.12.1](https://github.com/curtcox/Tools-for-pages-with-state-in-URL-fragments) so complete scripts—including source, input arguments, virtual workspace files, and max-step settings—travel inside client-side URL fragments.

## URL Formats

- `#v1.<lz-string>` — canonical compressed URL fragment written as you edit.
- `#<cid>` — immutable content-addressed [HashBin](https://hashbin.org/) document verified by size prefix and SHA-512 digest.
- `?example=<id>` — opens a sample from the [Sample Gallery](../gallery.html) and replaces the URL with its fragment.
- `#<encoded source>`, `?compressed=...`, `?doc=...` — legacy link formats supported for reading.

## HashBin Document Envelope

```json
{
  "format": "hashbin-diagram",
  "version": 1,
  "type": "gptscript",
  "src": "Name: hello\nSay hello.",
  "gptscript": {
    "input": "",
    "files": {},
    "maxSteps": 12
  }
}
```

Documents are capped at 5 MiB of UTF-8. Loading `#<cid>` links works immediately; saving via **Save to HashBin** requires a registered `hashbin-client-id` in `index.html`.

## QR Codes, Drafts & Local Library

- **QR Code**: Generates an SVG/PNG QR code of the current share link (or saved HashBin CID link) and includes a built-in camera and image QR scanner.
- **Local Drafts**: Unsaved edits are preserved under prefixed `gptscriptonline:` browser storage. Opening a shared link never silently overwrites your saved draft; restore it explicitly from **More ··· → Resume saved work**.
- **Local Library**: Use **Save**, **Save as…**, and **Library** in the toolbar to keep named scripts and explicit-save revision history in IndexedDB, with file and HashBin catalog export/import.
