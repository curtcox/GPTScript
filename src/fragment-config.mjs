import * as kit from '../vendor/fragment-kit-v0.12.1/src/index.js';
import appConfig from '../fragment-kit.config.json' with { type: 'json' };

export const config = kit.createConfig(appConfig);
export const DEFAULT_MAX_STEPS = 12;

export function sanitizeWorkspacePath(raw) {
  if (typeof raw !== 'string') throw new Error('Workspace file paths must be strings.');
  const clean = raw.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!clean || clean.length > 200 || clean.includes('\0')) throw new Error('Invalid workspace file path.');
  const parts = clean.split('/');
  if (parts.some(p => !p || p === '.' || p === '..')) throw new Error('Workspace file paths cannot traverse directories.');
  return parts.join('/');
}

export function normalizeFiles(raw) {
  if (raw == null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Workspace files must be an object mapping paths to text.');
  const entries = Object.entries(raw);
  if (entries.length > 64) throw new Error('Too many workspace files (maximum 64).');
  const out = {};
  for (const [key, value] of entries) {
    if (typeof value !== 'string') throw new Error(`Workspace file "${key}" must be text.`);
    const clean = sanitizeWorkspacePath(key);
    out[clean] = value;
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
    const rawSteps = meta.maxSteps == null ? DEFAULT_MAX_STEPS : Number(meta.maxSteps);
    if (!Number.isFinite(rawSteps)) throw new Error('Max steps must be a number.');
    const maxSteps = Math.max(1, Math.min(50, Math.round(rawSteps)));
    return {
      src: value.src,
      gptscript: {
        input: meta.input ?? '',
        files,
        maxSteps,
      },
    };
  },
  isDefault(doc) {
    return !doc.gptscript?.input && Object.keys(doc.gptscript?.files ?? {}).length === 0 && (doc.gptscript?.maxSteps ?? DEFAULT_MAX_STEPS) === DEFAULT_MAX_STEPS;
  },
};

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
