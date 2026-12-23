import { mountGallery, createStorage } from '../vendor/fragment-kit-v0.12.1/src/index.js';
import { createAi, createAiSettings, createSampleChooser, handleAiCallback } from '../vendor/fragment-kit-v0.12.1/src/ai/index.js';
import { urlState, config, type, DEFAULT_MAX_STEPS } from './fragment-config.mjs';

const container = document.getElementById('gallery');
let callback = false;
let error;
try { callback = handleAiCallback(); } catch (e) { error = e; }

if (error) {
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = error.message;
  container.append(status);
}

if (!callback && !error) {
  const links = { build: doc => urlState.build(doc, { url: new URL('./', location.href).href }) };
  const catalog = GPTScriptExamples.catalog.map(sample => ({
    id: sample.id,
    title: sample.label,
    tags: sample.tags,
    description: sample.description,
    document: {
      src: sample.src,
      gptscript: { input: sample.input || '', files: sample.files || {}, maxSteps: DEFAULT_MAX_STEPS },
    },
    cover: 'gallery/covers/' + sample.id + '.png',
  }));

  const ai = await createAi({ config, type, storage: createStorage({ prefix: config.storagePrefix }) });
  const chooser = createSampleChooser({ ai, catalog, urlState: links, container });
  if (ai) createAiSettings({ ai, container, onChange: () => void chooser.refresh() });
  mountGallery({ container, urlState: links, catalog });
  const search = container.querySelector('.fk-gallery-filters input');
  const tag = container.querySelector('.fk-gallery-filters select');
  if (search) search.id = 'search';
  if (tag) tag.id = 'tag';
}
