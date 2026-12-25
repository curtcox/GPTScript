import { mountGPTScriptAi } from './ai.mjs';
import { handleAiCallback } from './kit-ai.mjs';

let aiCallback = false;
let aiCallbackError;
try { aiCallback = handleAiCallback(); } catch (error) { aiCallbackError = error; }

import {
  RenderScheduler,
  showFailure,
  recordStep,
  loadExecutionSDK,
} from './kit.mjs';
import { createCodeEditor, annotate } from './code-editor.mjs';
import { mountDownloads } from './downloads.mjs';
import { mountInputs } from './inputs.mjs';
import { mountLayout } from './layout.mjs';
import { mountLibrary } from './library.mjs';
import { followAddress, openLink } from './navigation.mjs';
import { mountPageShell } from './page-shell.mjs';
import { mountPhoneToolbar } from './phone-toolbar.js';
import { refreshModelSelect } from './run-models.mjs';
import { createRunner } from './runner.mjs';
import { mountSharing } from './sharing.mjs';
import GPTScriptDrafts from './editor-drafts.mjs';
import {
  config,
  type,
  urlState,
  HashBinPanel,
  HashBinStore,
} from './fragment-config.mjs';
import { count } from './words.mjs';

(async () => {
  if (aiCallback) return;
  if (aiCallbackError) {
    document.getElementById('status').textContent = aiCallbackError.message;
    return;
  }

  const $ = id => document.getElementById(id);
  let navigationError = null;
  const status = text => { $('status').textContent = navigationError ?? text; };
  // For errors that may be a defect. The script's own errors, and what to do about them, stay plain.
  const fail = (error, doing, options) => showFailure($('status'), error, { doing, ...options });

  let aiMount = null;
  let navigationRevision = 0;
  let applying = false;
  let runSuppressed = false;
  let saved = null;
  let lastParsed = null;

  const shell = mountPageShell({ config });
  let local;
  try { local = window.localStorage; } catch {}
  const drafts = new GPTScriptDrafts(local);
  const sdk = await loadExecutionSDK();
  const jsRunner = GPTScriptSandbox.runner(sdk);

  const editor = createCodeEditor('editor');

  function state(name) { document.body.dataset.state = name; }

  const inputs = mountInputs({ onEdit: () => edited(), onInvalid: error => status(error.message) });

  function snapshot() {
    return type.normalize({ src: editor.getValue(), gptscript: inputs.value });
  }

  function fingerprint() { return JSON.stringify(snapshot()); }
  function persist(edit = false) { drafts.attempt(snapshot(), edit === true); }

  /* Changing which document the editor holds. Every way to open one calls leaveDocument, then showDocument. */

  /** Makes whatever is still on its way for the current document too late to apply. `from`: the panel whose own load goes on. */
  function supersede(from) {
    navigationError = null;
    urlState.cancel();
    for (const source of [panel, libraryPanel]) if (source && source !== from) source.cancelLoad();
    return ++navigationRevision;
  }

  /** Ends all work on the current document. A changed version of the same script keeps its run on screen. */
  function leaveDocument({ from, keepRun = false } = {}) {
    const revision = supersede(from);
    scheduler.cancel();
    aiMount?.cancel();
    runner.abandon();
    if (!keepRun) runner.clear();
    return revision;
  }

  /** Puts a document in the editor, without running it.
   * cid: where HashBin has it. address: 'keep' the page's, 'replace' it with the document's own, or treat this as an 'edit'.
   * record: how the library notes it, or null when it came from there. message: the status, instead of the analysis's.
   * Returns when the library has noted it. */
  function showDocument(value, { cid = null, address = 'replace', record = { record: false }, message } = {}) {
    const { src, gptscript } = type.normalize(value);
    applying = true;
    editor.setValue(src, -1);
    inputs.show(gptscript);
    applying = false;
    drafts.opened();
    saved = cid ? { fingerprint: fingerprint(), link: urlState.link(location.href, cid) } : null;
    if (address === 'edit') edited();
    else if (address === 'replace') history.replaceState(null, '', shareURL());
    scheduler.cancel();
    analyzeCurrent();
    if (message) status(message);
    return record ? libraryPanel?.opened(value, record) : undefined;
  }

  const output = new OutputView($('output-pane'), {
    onJumpToLine: line => {
      layout.selectTab('code');
      editor.gotoLine(line, 0, true);
      editor.focus();
    },
    onSendChat: text => void runner.chat(text),
    onResetChat: () => {
      runner.abandon();
      runner.clear();
      status('Chat session cleared — press Run to start fresh.');
    },
    onApplyFiles: files => {
      inputs.show({ files });
      edited();
      status('Applied run workspace files to starter files.');
    },
    onCopyPrompt: () => void copyAssembledPrompt(),
    onOpenAiSettings: () => {
      shell.drawer.open();
      document.querySelector('#more .fk-ai-settings')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },
  });
  output.clearRun();

  function analyzeCurrent() {
    const parsed = GPTScriptParser.parseGPTScript(editor.getValue());
    lastParsed = parsed;

    annotate(editor, parsed.diagnostics);

    inputs.explain(Object.keys(parsed.entry?.params ?? {}));
    const { input, files } = inputs.value;
    output.renderAnalysis(parsed, input, files);

    if (!runner.running) {
      const errCount = parsed.diagnostics.filter(d => d.severity === 'error').length;
      const warnCount = parsed.diagnostics.filter(d => d.severity === 'warning').length;
      if (errCount) {
        state('error');
        status(`${count(errCount, 'parse error')} · ${count(parsed.tools.length, 'tool')}`);
      } else {
        state('idle');
        status(`Ready · ${count(parsed.tools.length, 'tool')}${warnCount ? ` · ${count(warnCount, 'note')}` : ''} — press Run`);
      }
    }
    return parsed;
  }

  const runner = createRunner({
    output,
    onState(name, message) {
      state(name);
      if (message) status(message);
    },
    onFail: (error, doing) => fail(error, doing, { instructions: true }),
    onRunning: running => { $('stop').disabled = !running; },
  });

  async function copyAssembledPrompt() {
    const parsed = analyzeCurrent();
    if (!parsed.ok) {
      status('Fix parse errors before assembling prompt.');
      return;
    }
    try {
      const { input, files } = inputs.value;
      const dry = await GPTScriptRuntime.assembleDryRunPrompt(parsed, input, files);
      await navigator.clipboard.writeText(dry.promptText);
      status('Copied assembled prompt to clipboard.');
    } catch (err) {
      status('Could not copy prompt: ' + err.message);
    }
  }

  async function runScript() {
    navigationError = null;
    scheduler.cancel(); // This analyses the script itself; a pending pass would replace the run's status.
    runner.abandon();
    persist();
    const parsed = analyzeCurrent();
    if (!parsed.ok) {
      output.showView('graph');
      status('Fix syntax errors shown in diagnostics before running.');
      return;
    }

    output.showView('run');
    output.beginRun();
    layout.selectTab('output');

    const model = $('run-model').value;
    const done = await runner.run({
      parsed,
      ...snapshot().gptscript,
      model,
      generate: aiMount && model ? request => aiMount.ai.generate({ ...request, model }) : null,
      runJsTool: jsRunner,
    });
    if (!done) return;
    const time = `${(done.ms / 1000).toFixed(2)} s`;
    status(parsed.entry.chat ? `Chat ready (${time})` : `Finished in ${time} (${count(done.result.steps || 1, 'step')})`);
  }

  $('run').onclick = () => void runScript();
  $('stop').onclick = runner.stop;
  editor.commands.addCommand({
    name: 'run-gptscript',
    bindKey: { win: 'Ctrl-Enter', mac: 'Command-Enter|Ctrl-Enter' },
    exec: () => void runScript(),
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void runScript();
    }
  });

  const layout = mountLayout({ editor });

  // Output utility buttons
  $('copy-output').onclick = async () => {
    const text = output.text || GPTScriptParser.formatCliCommand(lastParsed, inputs.value.input);
    try { await navigator.clipboard.writeText(text); status('Copied output to clipboard.'); }
    catch { status('Copy unavailable here. Select and copy manually.'); }
  };
  $('clear-output').onclick = runner.clear;

  mountDownloads({ output, getSource: () => editor.getValue(), getFiles: () => inputs.value.files });

  // Fragment Kit Share, QR, HashBin, Local Library, and Drafts
  function links() { return urlState.build(snapshot(), runSuppressed ? { run: false } : {}); }
  function shareURL() { return saved?.fingerprint === fingerprint() ? saved.link : links().href; }
  const sharing = mountSharing({
    config,
    urlState,
    getSnapshot: snapshot,
    getURL: shareURL,
    openSave: () => panel.openSave(),
    closeSave: () => panel.dialog.close(),
    closeMenu: () => shell.drawer.dialog.close(),
    async onScan({ kind, cid, href }) {
      if (kind === 'cid') { await panel.load(cid); return; }
      const { search, hash } = new URL(href);
      history.pushState(null, '', location.pathname + search + hash);
      await openURL();
    },
  });

  const store = new HashBinStore();
  let libraryPanel = null;
  const panel = new HashBinPanel({
    store,
    urlState,
    container: $('more'),
    getSnapshot: snapshot,
    getFingerprint: fingerprint,
    onLoad(value, cid) {
      leaveDocument({ from: panel });
      return showDocument(value, { cid, record: cid ? { kind: 'cid', source: cid } : { record: false } });
    },
    onDetached: result => { void libraryPanel?.published(result); },
    onSaved(cid, fp, link) {
      urlState.cancel();
      saved = { fingerprint: fp, link };
      history.replaceState(null, '', link);
      sharing.saved(link);
    },
  });
  panel.dialog.addEventListener('close', sharing.saveClosed);

  libraryPanel = await mountLibrary({
    store,
    drafts,
    getSnapshot: snapshot,
    getFingerprint: fingerprint,
    onLoad(value) {
      leaveDocument({ from: libraryPanel });
      return showDocument(value, { record: null, message: 'Library revision loaded — press Run (Ctrl+Enter).' });
    },
    onFail: error => fail(error, 'Opening the library'),
  });

  // Zero-cost live analysis scheduler (250 ms debounce)
  const scheduler = new RenderScheduler({
    detect: () => {},
    render: () => analyzeCurrent(),
    renderDelay: 250,
  });

  function edited() {
    if (applying) return;
    supersede();
    libraryPanel?.changed();
    aiMount?.refreshSnapshot?.();
    persist(true);
    saved = null;
    urlState.write(snapshot(), runSuppressed ? { run: false } : {});
    scheduler.cancel();
    scheduler.schedule({ detect: false });
  }

  editor.session.on('change', edited);

  window.addEventListener('offline-before-reload', () => persist());
  window.addEventListener('beforeunload', () => persist());
  window.addEventListener('pagehide', () => {
    scheduler.cancel();
    runner.abandon();
    aiMount?.cancel();
    aiMount?.ai.disconnect();
  });

  drafts.mount($('more'), value => {
    leaveDocument();
    void showDocument(value, { message: 'Saved work restored — press Run.' });
    layout.selectTab('code');
  });

  const refreshModels = () => refreshModelSelect($('run-model'), aiMount?.ai);

  // Mount Fragment Kit AI (Ask + Settings + Compare models; shared ai client runs .gpt scripts too)
  aiMount = await mountGPTScriptAi({
    config,
    type,
    urlState: { ...urlState, commit: (doc, options) => urlState.commit(doc, { ...options, run: false }) },
    getSnapshot: snapshot,
    getFingerprint: fingerprint,
    container: $('more'),
    status,
    onModelsChanged: () => void refreshModels(),
    onApply: value => {
      leaveDocument({ keepRun: true });
      runSuppressed = true;
      void showDocument(value, { address: 'edit', message: 'AI change accepted — press Run (Ctrl+Enter).' });
    },
  });
  await refreshModels();

  /** Shows a problem with the link until the person does something else. */
  function showLinkError(message) {
    navigationError = message;
    state('error');
    status(message);
  }

  async function openURL() {
    const ownRevision = leaveDocument();
    const current = () => ownRevision === navigationRevision;
    saved = null;
    state('idle');
    try {
      const link = urlState.parse(location.href);
      recordStep('opened a script', { from: link.kind });
      runSuppressed = new URL(location.href).searchParams.get('run') === '0';
      const problem = await openLink(link, { panel, show: showDocument, analyze: analyzeCurrent });
      if (problem && current()) showLinkError(problem);
    } catch (error) {
      if (current()) {
        showLinkError(error.message);
        fail(error, 'Opening the link');
      }
    } finally {
      document.body.dataset.ready = 'true';
    }
  }

  followAddress(openURL);

  // The view tabs do this too, so the button waits in More and the header stays one row in wider fonts.
  shell.drawer.body.querySelector('#fk-chrome-toggle').after($('hide-editor'));
  mountPhoneToolbar({ header: shell.header, toolbar: document.querySelector('.toolbar'), menu: shell.drawer.body, keep: '.fk-tabs, #run, #stop' });
  await openURL();

  globalThis.GPTScriptOnline = {
    editor,
    output,
    snapshot,
    run: runScript,
    stop: runner.stop,
    selectTab: layout.selectTab,
    ai: aiMount,
    getParsed: () => lastParsed,
  };
})();
