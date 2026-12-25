import { createAi, createAskPanel, createAiSettings, createCompareModels } from './kit-ai.mjs';
import { createDialog, createStorage, element } from './kit.mjs';

const sameName = (a, b) => a.toLowerCase() === String(b).toLowerCase();

// What an AI suite case can expect of the changed script, by the name it uses for it.
const EXPECTATIONS = {
  chat: ({ entry }, value) => Boolean(entry.chat) === value,
  jsonResponse: ({ entry }, value) => Boolean(entry.jsonResponse) === value,
  temperature: ({ entry }, value) => entry.temperature === value,
  hasParam: ({ entry }, name) => Object.keys(entry.params).some(param => sameName(param, name)),
  hasTool: ({ entry }, name) => entry.tools.some(ref => sameName(ref.target, name)),
  hasContext: ({ entry }, name) => entry.context.some(ref => sameName(ref.target, name)),
  minTools: ({ tools }, least) => tools.length >= least,
};

export function createGPTScriptCheck() {
  return async ({ document: doc, expected }) => {
    const parsed = globalThis.GPTScriptParser.parseGPTScript(doc.src);
    return parsed.ok && Object.entries(EXPECTATIONS).every(([name, holds]) => expected?.[name] === undefined || holds(parsed, expected[name]));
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
