/* The page's address, and the document it leads to. */
import { sampleDocument, urlState } from './fragment-config.mjs';

// How to open the document each kind of link leads to. Each may return why it did not open.
const OPENERS = {
  async publish(_link, { panel, analyze }) {
    const result = await panel.published(location.hash);
    if (result?.snapshot && result.error) history.replaceState(null, '', urlState.build(result.snapshot).href);
    analyze();
  },
  source({ doc }, { show }) { void show(doc, { address: 'keep', record: { kind: 'link' } }); },
  example({ id }, { show }) {
    const sample = GPTScriptExamples.catalog.find(item => item.id === id);
    if (!sample) throw new Error('Sample not found. Open the Sample gallery to choose a script.');
    void show(sampleDocument(sample));
  },
  none(_link, { show }) { void show(sampleDocument(GPTScriptExamples.catalog[0]), { address: 'keep' }); },
  async cid({ cid }, { panel }) {
    const { opened, message } = await panel.load(cid);
    return opened ? null : message;
  },
};

/** Opens what a parsed link leads to. Resolves with why it did not open, if it is not already an error.
 * panel: the HashBin panel. show: the app's showDocument. analyze: analyses the document already in the editor. */
export async function openLink(link, { panel, show, analyze }) {
  const open = OPENERS[link.kind];
  return open ? open(link, { panel, show, analyze }) : void analyze();
}

/** Calls `open` when the page's address changes, once for each change. */
export function followAddress(open) {
  let last = location.href;
  const navigate = event => {
    if (event.type === 'hashchange' && event.newURL !== location.href) return;
    if (location.href === last) return;
    last = location.href;
    void open();
  };
  window.addEventListener('hashchange', navigate);
  window.addEventListener('popstate', navigate);
}
