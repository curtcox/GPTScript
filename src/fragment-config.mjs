import * as kit from '../vendor/fragment-kit-v0.12.1/src/index.js';
import './gptscript-document.js';
import appConfig from '../fragment-kit.config.json' with { type: 'json' };

export const config = kit.createConfig(appConfig);

const { MAX_STEPS, MAX_FILES, clampSteps, sanitizePath } = globalThis.GPTScriptDocument;

export function normalizeFiles(raw) {
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Workspace files must be an object mapping paths to text.');
  const entries = Object.entries(raw);
  if (entries.length > MAX_FILES) throw new Error(`Too many workspace files (maximum ${MAX_FILES}).`);
  const out = {};
  for (const [key, value] of entries) {
    if (typeof value !== 'string') throw new Error(`Workspace file "${key}" must be text.`);
    out[sanitizePath(key)] = value;
  }
  return out;
}

export const type = {
  type: 'gptscript',
  settingsKeys: [],
  fileName: 'script.json',
  contentType: 'application/json',
  normalize(value) {
    if (typeof value?.src !== 'string') throw new Error('GPTScript source must be text.');
    const meta = value.gptscript ?? {};
    if (meta && (typeof meta !== 'object' || Array.isArray(meta))) throw new Error('Invalid gptscript metadata.');
    if (meta.input != null && typeof meta.input !== 'string') throw new Error('Script input must be text.');
    const files = normalizeFiles(meta.files);
    const rawSteps = meta.maxSteps == null ? MAX_STEPS.default : Number(meta.maxSteps);
    if (!Number.isFinite(rawSteps)) throw new Error('Max steps must be a number.');
    return {
      src: value.src,
      gptscript: {
        input: meta.input ?? '',
        files,
        maxSteps: clampSteps(rawSteps),
      },
    };
  },
  isDefault(doc) {
    return !doc.gptscript?.input && Object.keys(doc.gptscript?.files ?? {}).length === 0 && (doc.gptscript?.maxSteps ?? MAX_STEPS.default) === MAX_STEPS.default;
  },
};

/** The document a gallery sample opens as. */
export const sampleDocument = ({ src, input, files }) => type.normalize({ src, gptscript: { input, files } });

export const urlState = kit.createUrlState({ config, type });

export const HashBinDocuments = {
  ...urlState.documents,
  MAX_BYTES: config.maxBytes,
  link: urlState.link,
  ...Object.fromEntries(['bytes', 'encode64', 'decode64', 'isCID', 'cidLength', 'verify'].map(key => [key, kit[key]])),
  cid: value => kit.cid(value, config.allowedHosts),
};

export function publishTransactions(storage) {
  if (!storage) return undefined;
  return kit.createStorage({ prefix: config.storagePrefix, storage });
}

export class HashBinStore extends kit.HashBinStore {
  constructor(options = {}) {
    let storage;
    try { storage = globalThis.sessionStorage; } catch {}
    super({ config, type, transactionStorage: publishTransactions(storage), ...options });
  }
}

/** The kit's panel, whose load() also says whether the document opened and, if not, what it told the reader. */
export class HashBinPanel extends kit.HashBinPanel {
  constructor({ onLoad, ...options }) {
    super({
      ...options,
      onLoad: async (value, cid) => {
        await onLoad(value, cid);
        this.opened = true;
      },
    });
  }
  async load(input) {
    this.opened = false;
    await super.load(input);
    // The panel offers a report beside its own message; the first node is the message alone.
    return { opened: this.opened, message: this.status.firstChild?.textContent ?? '' };
  }
}

export const ShareLinks = {
  build: ({ url, run, view, ...doc }) => urlState.build(doc, { url, run, view }),
  parse: href => {
    const intent = urlState.parse(href);
    return intent.kind === 'none' ? null : { ...intent, ...intent.doc };
  },
};

export const LZString = {
  compressToEncodedURIComponent: kit.compress,
  decompressFromEncodedURIComponent: kit.decompress,
};

export { ShareClient } from '../vendor/fragment-kit-v0.12.1/src/index.js';

export const loadExecutionSDK = () => import('../vendor/fragment-kit-v0.12.1/vendor/hashbin-sdk-v0.4.0.mjs?execution');
