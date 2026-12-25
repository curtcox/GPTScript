/* The Inputs pane: what a run is given besides the script. That is the input text, the most steps it may take, and the
 * files its workspace starts with. */
import { normalizeFiles } from './fragment-config.mjs';
import { count } from './words.mjs';

/** The starter files: a chip for each, and an editor for the selected one. */
function mountFiles({ onEdit, onInvalid }) {
  const $ = id => document.getElementById(`workspace-file-${id}`);
  const name = $('name');
  const content = $('content');
  let files = {};
  let selected = '';

  function render() {
    const names = Object.keys(files).sort();
    if (!names.includes(selected)) selected = names[0] || '';
    $('list').replaceChildren(...names.map(chip));
    content.hidden = $('delete').hidden = !selected;
    content.value = selected ? files[selected] : '';
  }

  function chip(file) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'file-chip' + (file === selected ? ' selected' : '');
    button.textContent = file;
    button.onclick = () => {
      selected = file;
      render();
    };
    return button;
  }

  $('add').onclick = () => {
    const raw = name.value.trim();
    if (!raw) return;
    try {
      const clean = GPTScriptDocument.sanitizePath(raw);
      files = normalizeFiles({ [clean]: '', ...files });
      selected = clean;
    } catch (error) {
      onInvalid(error);
      return;
    }
    name.value = '';
    render();
    onEdit();
  };

  content.oninput = () => {
    if (!selected) return;
    files[selected] = content.value;
    onEdit();
  };

  $('delete').onclick = () => {
    if (!selected) return;
    delete files[selected];
    selected = '';
    render();
    onEdit();
  };

  return {
    get files() { return files; },
    show(value) {
      files = { ...value };
      selected = '';
      render();
    },
  };
}

/** onEdit: the person changed an input. onInvalid: they gave a file name that cannot be used, for the reason in the error. */
export function mountInputs({ onEdit, onInvalid }) {
  const $ = id => document.getElementById(id);
  const input = $('script-input');
  const steps = $('max-steps');
  const { min, max, default: value } = GPTScriptDocument.MAX_STEPS;
  Object.assign(steps, { min, max, value });

  const files = mountFiles({ onEdit: edited, onInvalid });
  input.oninput = steps.onchange = edited;

  function edited() {
    summarize();
    onEdit();
  }

  function summarize() {
    const fileCount = Object.keys(files.files).length;
    const parts = [input.value.trim() && 'input', fileCount && count(fileCount, 'file')];
    $('input-count').textContent = parts.filter(Boolean).join(' · ') || 'empty';
  }

  return {
    /** The inputs, as a document's `gptscript` holds them. */
    get value() { return { input: input.value, files: files.files, maxSteps: steps.value }; },
    /** Shows other inputs, all or some. This is not an edit by the person. */
    show(shown) {
      if ('input' in shown) input.value = shown.input;
      if ('maxSteps' in shown) steps.value = String(shown.maxSteps);
      if ('files' in shown) files.show(shown.files);
      summarize();
    },
    /** Says how to give the script's parameters. */
    explain(params) {
      $('input-hint').textContent = params.length
        ? `Params: ${params.join(', ')} (plain text, --key val, or JSON)`
        : 'Optional input text or JSON arguments';
    },
  };
}
