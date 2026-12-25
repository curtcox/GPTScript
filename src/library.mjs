/* The library of documents kept on this device. */
import { createLibraryPanel, openLibrary } from './kit.mjs';
import { config, type, urlState } from './fragment-config.mjs';

const describe = ({ src }) => GPTScriptParser.parseGPTScript(src).entry?.name || src;

/** Mounts the library's panel, which `options` complete. Resolves with null after onFail(error) if it cannot open. */
export async function mountLibrary({ onFail, ...options }) {
  try {
    const library = await openLibrary({ config, type, describe });
    return createLibraryPanel({ library, urlState, container: document.querySelector('.toolbar'), ...options });
  } catch (error) {
    onFail(error);
    return null;
  }
}
