import { createAi, createAskPanel, createAiSettings, createCompareModels } from '../vendor/fragment-kit-v0.12.1/src/ai/index.js';
import { createDialog, createStorage, element } from '../vendor/fragment-kit-v0.12.1/src/index.js';

export function createGPTScriptCheck() {
  return async ({ document: doc, expected }) => {
    const parsed = globalThis.GPTScriptParser.parseGPTScript(doc.src);
    if (!parsed.ok) return false;
    if (!expected || typeof expected !== 'object') return true;
    const entry = parsed.entry;
    if (expected.chat !== undefined && Boolean(entry.chat) !== expected.chat) return false;
    if (expected.jsonResponse !== undefined && Boolean(entry.jsonResponse) !== expected.jsonResponse) return false;
    if (expected.temperature !== undefined && entry.temperature !== expected.temperature) return false;
    if (expected.hasParam && !Object.keys(entry.params || {}).some(k => k.toLowerCase() === String(expected.hasParam).toLowerCase())) return false;
    if (expected.hasTool && !entry.tools.some(t => t.target.toLowerCase() === String(expected.hasTool).toLowerCase())) return false;
    if (expected.hasContext && !entry.context.some(c => c.target.toLowerCase() === String(expected.hasContext).toLowerCase())) return false;
    if (expected.minTools !== undefined && parsed.tools.length < expected.minTools) return false;
    return true;
  };
}

export async function mountGPTScriptAi({ config, type, urlState, getSnapshot, getFingerprint, onApply, container, status, onModelsChanged }) {
  type.ai = {
    describe: `GPTScript Online document: src is a .gpt script (preamble directives ${globalThis.GPTScriptLanguage.DIRECTIVES.map(directive => directive.label).join(', ')}; tools are separated by ---); gptscript.input is starter input/args; gptscript.files maps workspace filenames to text; gptscript.maxSteps is an integer ${globalThis.GPTScriptDocument.MAX_STEPS.min}..${globalThis.GPTScriptDocument.MAX_STEPS.max}. Preserve unrelated tools and settings. Scripts execute only after an explicit Run click.`,
    paths: ['/src', '/gptscript/input'],
    validate: doc => {
      const parsed = globalThis.GPTScriptParser.parseGPTScript(doc.src);
      if (!parsed.ok) {
        const first = parsed.diagnostics.find(d => d.severity === 'error');
        throw new Error(first ? first.message : 'GPTScript contains syntax errors.');
      }
    },
    checks: {
      parsesAndMatches: createGPTScriptCheck(),
    },
  };

  const storage = createStorage({ prefix: config.storagePrefix });
  const ai = await createAi({ config, type, storage });
  if (!ai) return null;

  const dialog = createDialog('Ask for a GPTScript change', { id: 'gptscript-ai' });
  const ask = createAskPanel({ ai, type, urlState, getSnapshot, getFingerprint, onApply, container: dialog.body });
  dialog.dialog.addEventListener('close', () => ask.cancel());

  const button = element('button', 'Ask', { type: 'button', id: 'ask-open' });
  button.onclick = () => {
    dialog.open();
    ask.open();
  };
  document.querySelector('.toolbar').prepend(button);

  createAiSettings({
    ai,
    container,
    onChange: () => {
      ask.refreshModels();
      onModelsChanged?.();
    },
  });

  let comparison;
  const compare = element('button', 'Compare models', { type: 'button', id: 'compare-models' });
  compare.onclick = async () => {
    try {
      if (!comparison) {
        const response = await fetch('ai-suite.json');
        if (!response.ok) throw new Error('AI suite is unavailable.');
        comparison = createCompareModels({ ai, type, suite: await response.json(), storage, getSnapshot, getFingerprint, onApply, urlState });
      }
      await comparison.refresh();
      comparison.open();
    } catch (error) {
      status(error.message);
    }
  };
  container.append(compare);

  return { cancel: ask.cancel, refreshSnapshot: ask.refreshSnapshot, ai, type, refreshModels: ask.refreshModels };
}
