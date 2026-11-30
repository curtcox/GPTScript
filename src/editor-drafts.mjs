import { LocalDrafts } from '../vendor/fragment-kit-v0.5.0/src/index.js';
import { type } from './fragment-config.mjs';

export default class GPTScriptDrafts extends LocalDrafts {
  constructor(storage) {
    super({
      storage,
      key: 'gptscriptonline:work',
      parse: text => {
        try {
          return type.normalize(JSON.parse(text));
        } catch {
          return null;
        }
      },
    });
  }
}
