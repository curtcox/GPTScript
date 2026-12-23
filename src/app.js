import { mountGPTScriptAi } from './ai.mjs';
import { handleAiCallback } from '../vendor/fragment-kit-v0.12.0/src/ai/index.js';

let aiCallback = false;
let aiCallbackError;
try { aiCallback = handleAiCallback(); } catch (error) { aiCallbackError = error; }

import {
  RenderScheduler,
  HashBinPanel,
  compactShell,
  createShell,
  mountMobileTabs,
  createShareDialog,
  createQrDialog,
  openLibrary,
  createLibraryPanel,
  showFailure,
  recordStep,
} from '../vendor/fragment-kit-v0.12.0/src/index.js';
import { mountPhoneToolbar } from './phone-toolbar.js';
import GPTScriptDrafts from './editor-drafts.mjs';
import {
  config,
  type,
  urlState,
  HashBinDocuments,
  HashBinStore,
  LZString,
  DEFAULT_MAX_STEPS,
  sanitizeWorkspacePath,
  loadExecutionSDK,
} from './fragment-config.mjs';

Object.assign(globalThis, { HashBinDocuments, LZString });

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
  const storage = kind => { try { return window[kind]; } catch { return undefined; } };
  const local = storage('localStorage');

  let aiMount = null;
  let navigationRevision = 0;
  let qrSave = false;
  let applying = false;
  let runSuppressed = false;
  let saved = null;
  let activeController = null;
  let activeSession = null;
  let activeFiles = {};
  let selectedFile = '';
  let lastParsed = null;

  // Compact Fragment Kit shell
  const oldHeader = document.querySelector('header');
  const brand = oldHeader.querySelector('.brand');
  oldHeader.remove();
  const shell = createShell({ config });
  shell.header.querySelector('.fk-brand').replaceChildren(...brand.childNodes);
  shell.header.querySelector('.fk-brand').href = new URL('./', location.href).href;
  shell.toolbar.remove();
  shell.status.remove();
  compactShell({
    header: shell.header,
    toolbar: document.querySelector('.toolbar'),
    status: document.querySelector('body > footer'),
  });
  shell.header.querySelector('.fk-more').id = 'more-toggle';
  document.querySelector('.toolbar > #more-toggle')?.remove();
  shell.drawer.body.append($('more'));
  $('more').hidden = false;

  const drafts = new GPTScriptDrafts(local);
  const sdk = await loadExecutionSDK();
  const jsRunner = GPTScriptSandbox.runner(sdk);

  // Ace Editor setup with custom GPTScript mode and directive/sys.* completion
  const editor = ace.edit('editor');
  editor.setTheme('ace/theme/chrome');
  editor.session.setMode('ace/mode/gptscript');
  editor.setOptions({
    enableBasicAutocompletion: true,
    enableLiveAutocompletion: true,
    showPrintMargin: false,
    tabSize: 2,
    useSoftTabs: true,
    fontSize: 14,
  });
  editor.session.setUseWorker(false);
  editor.session.setUseWrapMode(true);

  const langTools = ace.require?.('ace/ext/language_tools');
  if (langTools) {
    const completions = [
      'Name: ', 'Description: ', 'Tools: ', 'Context: ', 'Share Tools: ', 'Share Context: ',
      'Param: ', 'Model Name: ', 'Global Model Name: ', 'Temperature: ', 'Max Tokens: ',
      'JSON Response: true', 'Chat: true', 'Internal Prompt: false', '#!sys.echo', '#!/usr/bin/env node',
      ...Object.keys(GPTScriptWorkspace.BUILT_IN_SPECS),
    ].map(value => ({ caption: value.trim(), value, meta: value.startsWith('sys.') ? 'sys tool' : 'gptscript' }));
    langTools.setCompleters([{
      getCompletions(_ed, _session, _pos, _prefix, callback) { callback(null, completions); },
    }]);
  }

  function state(name) { document.body.dataset.state = name; }

  // Virtual workspace starter files UI
  function renderFileControls() {
    const names = Object.keys(activeFiles).sort();
    const list = $('workspace-file-list');
    list.replaceChildren();
    if (!names.includes(selectedFile)) selectedFile = names[0] || '';

    for (const name of names) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'file-chip' + (name === selectedFile ? ' selected' : '');
      chip.textContent = name;
      chip.onclick = () => {
        selectedFile = name;
        renderFileControls();
      };
      list.append(chip);
    }

    const editorArea = $('workspace-file-content');
    const deleteBtn = $('workspace-file-delete');
    if (selectedFile && Object.hasOwn(activeFiles, selectedFile)) {
      editorArea.hidden = false;
      deleteBtn.hidden = false;
      editorArea.value = activeFiles[selectedFile];
    } else {
      editorArea.hidden = true;
      deleteBtn.hidden = true;
      editorArea.value = '';
    }
    updateInputBadge();
  }

  function updateInputBadge() {
    const fileCount = Object.keys(activeFiles).length;
    const hasInput = Boolean($('script-input').value.trim());
    const parts = [];
    if (hasInput) parts.push('input');
    if (fileCount) parts.push(`${fileCount} file${fileCount === 1 ? '' : 's'}`);
    $('input-count').textContent = parts.length ? parts.join(' · ') : 'empty';
  }

  $('workspace-file-add').onclick = () => {
    const raw = $('workspace-file-name').value.trim();
    if (!raw) return;
    try {
      const clean = sanitizeWorkspacePath(raw);
      if (!Object.hasOwn(activeFiles, clean)) activeFiles[clean] = '';
      selectedFile = clean;
      $('workspace-file-name').value = '';
      renderFileControls();
      edited();
    } catch (err) {
      status(err.message);
    }
  };

  $('workspace-file-content').oninput = () => {
    if (!selectedFile) return;
    activeFiles[selectedFile] = $('workspace-file-content').value;
    edited();
  };

  $('workspace-file-delete').onclick = () => {
    if (!selectedFile) return;
    delete activeFiles[selectedFile];
    selectedFile = '';
    renderFileControls();
    edited();
  };

  function snapshot() {
    const rawSteps = Number($('max-steps').value);
    const maxSteps = Number.isFinite(rawSteps) ? Math.max(1, Math.min(50, Math.round(rawSteps))) : DEFAULT_MAX_STEPS;
    return {
      src: editor.getValue(),
      gptscript: {
        input: $('script-input').value,
        files: { ...activeFiles },
        maxSteps,
      },
    };
  }

  function fingerprint() { return JSON.stringify(snapshot()); }
  function persist(edit = false) { drafts.attempt(snapshot(), edit === true); }

  function apply(value) {
    aiMount?.cancel();
    stopRun();
    applying = true;
    const normalized = type.normalize(value);
    editor.setValue(normalized.src, -1);
    $('script-input').value = normalized.gptscript.input;
    activeFiles = { ...normalized.gptscript.files };
    selectedFile = Object.keys(activeFiles).sort()[0] || '';
    $('max-steps').value = String(normalized.gptscript.maxSteps);
    renderFileControls();
    applying = false;
    drafts.opened();
  }

  const output = new OutputView($('output-pane'), {
    onJumpToLine: line => {
      selectTab('code');
      editor.gotoLine(line, 0, true);
      editor.focus();
    },
    onSendChat: text => void sendChatMessage(text),
    onResetChat: () => {
      stopRun();
      activeSession = null;
      output.clearRun();
      status('Chat session cleared — press Run to start fresh.');
    },
    onApplyFiles: files => {
      activeFiles = { ...files };
      renderFileControls();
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

    // Update Ace annotations
    editor.session.setAnnotations(parsed.diagnostics.map(d => ({
      row: Math.max(0, (d.line || 1) - 1),
      column: d.column || 0,
      text: d.message,
      type: d.severity === 'error' ? 'error' : 'warning',
    })));

    // Update input hint from entry tool Params
    const params = parsed.entry ? Object.entries(parsed.entry.params || {}) : [];
    $('input-hint').textContent = params.length
      ? 'Params: ' + params.map(([k]) => k).join(', ') + ' (plain text, --key val, or JSON)'
      : 'Optional input text or JSON arguments';

    output.renderAnalysis(parsed, $('script-input').value, activeFiles);

    if (!activeController) {
      const errCount = parsed.diagnostics.filter(d => d.severity === 'error').length;
      const warnCount = parsed.diagnostics.filter(d => d.severity === 'warning').length;
      if (errCount) {
        state('error');
        status(`${errCount} parse error${errCount === 1 ? '' : 's'} · ${parsed.tools.length} tool${parsed.tools.length === 1 ? '' : 's'}`);
      } else {
        state('idle');
        status(`Ready · ${parsed.tools.length} tool${parsed.tools.length === 1 ? '' : 's'}${warnCount ? ` · ${warnCount} note${warnCount === 1 ? '' : 's'}` : ''} — press Run`);
      }
    }
    return parsed;
  }

  async function refreshModelSelect() {
    const select = $('run-model');
    if (!select) return;
    const prev = select.value;
    select.replaceChildren();
    const list = aiMount?.ai ? await aiMount.ai.models({ capability: 'generate' }).catch(() => []) : [];
    const usable = list.filter(m => !m.ref.startsWith('paste:'));
    if (!usable.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No model connected (Paste / Local tools)';
      select.append(opt);
      return;
    }
    for (const model of usable) {
      const opt = document.createElement('option');
      opt.value = model.ref;
      opt.textContent = model.name ? `${model.name} (${model.destination})` : model.ref;
      select.append(opt);
    }
    if (usable.some(m => m.ref === prev)) select.value = prev;
  }

  function stopRun() {
    if (activeController) {
      activeController.abort(new Error('Stopped by user.'));
      activeController = null;
    }
    $('stop').disabled = true;
    output.setChatActive(Boolean(activeSession?.isChat), false);
  }

  async function copyAssembledPrompt() {
    const parsed = analyzeCurrent();
    if (!parsed.ok) {
      status('Fix parse errors before assembling prompt.');
      return;
    }
    try {
      const dry = await GPTScriptRuntime.assembleDryRunPrompt(parsed, $('script-input').value, activeFiles);
      await navigator.clipboard.writeText(dry.promptText);
      status('Copied assembled prompt to clipboard.');
    } catch (err) {
      status('Could not copy prompt: ' + err.message);
    }
  }

  async function runScript() {
    navigationError = null;
    scheduler.cancel(); // This analyses the script itself; a pending pass would replace the run's status.
    stopRun();
    persist();
    const parsed = analyzeCurrent();
    if (!parsed.ok) {
      output.showView('graph');
      status('Fix syntax errors shown in diagnostics before running.');
      return;
    }

    output.showView('run');
    output.beginRun();
    selectTab('output');

    const controller = new AbortController();
    activeController = controller;
    $('stop').disabled = false;
    state('running');
    status('Running GPTScript…');

    const selectedModel = $('run-model')?.value || '';
    const generateFn = aiMount?.ai && selectedModel
      ? req => aiMount.ai.generate({ ...req, model: selectedModel })
      : null;

    const snap = snapshot();
    const runtime = GPTScriptRuntime.createRuntime({
      parsed,
      input: snap.gptscript.input,
      files: snap.gptscript.files,
      maxSteps: snap.gptscript.maxSteps,
      model: selectedModel,
      generate: generateFn,
      runJsTool: jsRunner,
      onEvent: event => output.appendEvent(event),
      onPrompt: ({ message, signal }) => output.requestInlinePrompt(message, signal),
    });

    activeSession = runtime.isChat ? runtime : null;
    output.setChatActive(runtime.isChat, true);
    const started = performance.now();

    try {
      const result = await runtime.run(controller.signal);
      const elapsed = ((performance.now() - started) / 1000).toFixed(2);
      recordStep('ran the script', { finished: true, steps: result.steps || 1, ms: Math.round(performance.now() - started) });
      state('done');
      status(runtime.isChat ? `Chat ready (${elapsed} s)` : `Finished in ${elapsed} s (${result.steps || 1} step${result.steps === 1 ? '' : 's'})`);
    } catch (err) {
      if (controller.signal.aborted) {
        state('idle');
        status('Stopped');
        recordStep('stopped the script');
        output.appendEvent({ type: 'note', text: 'Execution stopped.' });
      } else {
        state('error');
        recordStep('ran the script', { finished: false, ms: Math.round(performance.now() - started) });
        fail(err, 'Running the script', { instructions: true });
        const needsModel = /No LLM model|Review and allow|Connect |API key|consent/i.test(err.message);
        output.appendEvent({ type: 'error', message: err.message, offerSettings: needsModel });
      }
    } finally {
      if (activeController === controller) activeController = null;
      $('stop').disabled = true;
      output.setChatActive(Boolean(activeSession?.isChat), false);
    }
  }

  async function sendChatMessage(text) {
    if (!activeSession || activeController) return;
    const controller = new AbortController();
    activeController = controller;
    $('stop').disabled = false;
    output.setChatActive(true, true);
    state('running');
    status('Waiting for reply…');
    try {
      await activeSession.sendChat(text, controller.signal);
      state('done');
      recordStep('chatted with the script', { finished: true });
      status('Chat ready');
    } catch (err) {
      if (controller.signal.aborted) {
        state('idle');
        status('Stopped');
      } else {
        state('error');
        recordStep('chatted with the script', { finished: false });
        fail(err, 'Chatting with the script', { instructions: true });
        output.appendEvent({ type: 'error', message: err.message, offerSettings: true });
      }
    } finally {
      if (activeController === controller) activeController = null;
      $('stop').disabled = true;
      output.setChatActive(true, false);
    }
  }

  $('run').onclick = () => void runScript();
  $('stop').onclick = () => stopRun();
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

  // Mobile / desktop view tabs via Fragment Kit mountMobileTabs
  const mobile = matchMedia('(max-width:767px)');
  let activePanel = -1;
  const moveInput = () => {
    (mobile.matches || activePanel !== -1 ? $('workspace') : $('code-pane')).append($('input-pane'));
  };
  moveInput();
  mobile.addEventListener('change', moveInput);

  const labels = ['code', 'output', 'input'];
  const tabs = mountMobileTabs({
    desktop: true,
    container: document.querySelector('.toolbar'),
    panels: [
      { label: 'Code', panel: $('code-pane') },
      { label: 'Output', panel: $('output-pane') },
      { label: 'Inputs', panel: $('input-pane') },
    ],
    onChange: index => {
      activePanel = index;
      moveInput();
      document.body.classList.remove('editor-hidden');
      $('hide-editor').textContent = index === -1 || index === 0 ? 'Hide editor' : 'Show editor';
      $('workspace').dataset.tab = index === -1 ? 'split' : labels[index];
      if (index === 2) $('input-pane').querySelector('details').open = true;
      editor.resize();
    },
  });
  for (const [index, button] of [...document.querySelectorAll('.fk-tabs button')].slice(0, 3).entries()) {
    button.id = labels[index] + '-tab';
    $(labels[index] === 'code' ? 'code-pane' : labels[index] + '-pane').setAttribute('aria-labelledby', button.id);
  }
  function selectTab(tab) { tabs.select(labels.indexOf(tab)); }
  if (mobile.matches) selectTab('output');
  $('hide-editor').onclick = () => tabs.select(tabs.getView() === 'split' || tabs.getView() === 0 ? 1 : 'split');

  // Resizable desktop split divider
  function resizeAt(clientX) {
    const bounds = $('workspace').getBoundingClientRect();
    const ratio = Math.max(20, Math.min(80, ((clientX - bounds.left) / bounds.width) * 100));
    document.documentElement.style.setProperty('--editor-width', ratio + '%');
    $('splitter').setAttribute('aria-valuenow', String(Math.round(ratio)));
    editor.resize();
  }
  $('splitter').onpointerdown = event => {
    $('splitter').setPointerCapture(event.pointerId);
    $('splitter').onpointermove = move => resizeAt(move.clientX);
  };
  $('splitter').onpointerup = () => { $('splitter').onpointermove = null; };
  $('splitter').onkeydown = event => {
    if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      const width = Number($('splitter').getAttribute('aria-valuenow')) + (event.key === 'ArrowLeft' ? -3 : 3);
      const bounds = $('workspace').getBoundingClientRect();
      resizeAt(bounds.left + (bounds.width * width) / 100);
    }
  };
  window.addEventListener('resize', () => editor.resize());

  // Output utility buttons
  $('copy-output').onclick = async () => {
    const text = output.text || GPTScriptParser.formatCliCommand(lastParsed, $('script-input').value);
    try { await navigator.clipboard.writeText(text); status('Copied output to clipboard.'); }
    catch { status('Copy unavailable here. Select and copy manually.'); }
  };
  $('clear-output').onclick = () => {
    activeSession = null;
    output.clearRun();
  };

  // Native Download modal dialog (follows modern-web-guidance dialog rules)
  const downloadDialog = $('download-dialog');
  downloadDialog.addEventListener('close', () => { downloadDialog.returnValue = ''; });
  $('download-open').onclick = () => {
    $('download-svg').disabled = !output.graphSvg;
    $('download-png').disabled = !output.graphSvg;
    $('download-trace').disabled = !output.text;
    $('download-files').disabled = Object.keys(activeFiles).length === 0;
    $('download-status').textContent = '';
    downloadDialog.showModal();
  };
  $('download-source').onclick = () => GPTScriptExport.download(editor.getValue(), 'script.gpt', 'text/plain;charset=utf-8');
  $('download-trace').onclick = () => GPTScriptExport.download(output.text, 'trace.md', 'text/markdown;charset=utf-8');
  $('download-svg').onclick = () => GPTScriptExport.download(output.graphSvg, 'tool-graph.svg', 'image/svg+xml');
  $('download-png').onclick = async () => {
    try {
      const blob = await GPTScriptExport.svgToPng(output.graphSvg);
      GPTScriptExport.download(blob, 'tool-graph.png', 'image/png');
    } catch (err) {
      showFailure($('download-status'), err, { doing: 'Exporting the graph as PNG' });
    }
  };
  for (const format of ['source', 'trace', 'svg', 'png', 'files']) {
    $('download-' + format).addEventListener('click', () => recordStep('downloaded', { format }));
  }
  $('download-files').onclick = () => GPTScriptExport.download(JSON.stringify(activeFiles, null, 2), 'workspace-files.json', 'application/json');

  // Fragment Kit Share, QR, HashBin, Local Library, and Drafts
  function links() { return urlState.build(snapshot(), runSuppressed ? { run: false } : {}); }
  function shareURL() { return saved?.fingerprint === fingerprint() ? saved.link : links().href; }
  const openSave = () => panel.openSave();
  const share = createShareDialog({ urlState, getSnapshot: snapshot, onSave: openSave });
  const qr = createQrDialog({
    config,
    urlState,
    onLoad: async outcome => {
      if (outcome.kind === 'cid') { await panel.load(outcome.cid); return; }
      const url = new URL(outcome.href);
      history.pushState(null, '', location.pathname + url.search + url.hash);
      await openURL();
    },
    onSave: () => { qrSave = true; qr.dialog.close(); return openSave(); },
  });
  $('share-open').onclick = () => { shell.drawer.dialog.close(); share.open(); };
  $('qr-open').onclick = () => { shell.drawer.dialog.close(); qr.open(shareURL()); };

  const store = new HashBinStore();
  let libraryPanel = null;
  const panel = new HashBinPanel({
    store,
    urlState,
    container: $('more'),
    getSnapshot: snapshot,
    getFingerprint: fingerprint,
    async onLoad(value, cid) {
      navigationRevision++;
      urlState.cancel();
      scheduler.cancel();
      apply(value);
      const link = cid ? urlState.link(location.href, cid) : links().href;
      saved = cid ? { fingerprint: fingerprint(), link } : null;
      history.replaceState(null, '', link);
      await libraryPanel?.opened(value, cid ? { kind: 'cid', source: cid } : { record: false });
      analyzeCurrent();
    },
    onDetached: result => { void libraryPanel?.published(result); },
    onSaved(cid, fp, link) {
      urlState.cancel();
      saved = { fingerprint: fp, link };
      history.replaceState(null, '', link);
      qr.setLink(link);
      if (qrSave) { qrSave = false; panel.dialog.close(); qr.open(link); }
    },
  });
  panel.dialog.addEventListener('close', () => { qrSave = false; });

  const library = await openLibrary({
    config,
    type,
    describe: doc => {
      const parsed = GPTScriptParser.parseGPTScript(doc.src);
      return parsed.entry?.name || doc.src;
    },
  }).catch(err => { fail(err, 'Opening the library'); return null; });

  if (library) {
    libraryPanel = createLibraryPanel({
      library,
      store,
      urlState,
      getSnapshot: snapshot,
      getFingerprint: fingerprint,
      container: document.querySelector('.toolbar'),
      drafts,
      onLoad: value => {
        navigationRevision++;
        panel.cancelLoad();
        scheduler.cancel();
        apply(value);
        history.replaceState(null, '', links().href);
        analyzeCurrent();
        status('Library revision loaded — press Run (Ctrl+Enter).');
      },
    });
  }

  // Zero-cost live analysis scheduler (250 ms debounce)
  const scheduler = new RenderScheduler({
    detect: () => {},
    render: () => analyzeCurrent(),
    renderDelay: 250,
  });

  function edited() {
    if (applying) return;
    navigationError = null;
    navigationRevision++;
    urlState.cancel();
    panel.cancelLoad();
    libraryPanel?.cancelLoad();
    libraryPanel?.changed();
    aiMount?.refreshSnapshot?.();
    persist(true);
    updateInputBadge();
    saved = null;
    urlState.write(snapshot(), runSuppressed ? { run: false } : {});
    scheduler.cancel();
    scheduler.schedule({ detect: false });
  }

  editor.session.on('change', edited);
  $('script-input').oninput = edited;
  $('max-steps').onchange = edited;

  window.addEventListener('offline-before-reload', () => persist());
  window.addEventListener('beforeunload', () => persist());
  window.addEventListener('pagehide', () => {
    scheduler.cancel();
    stopRun();
    aiMount?.cancel();
    aiMount?.ai.disconnect();
  });

  drafts.mount($('more'), value => {
    panel.cancelLoad();
    scheduler.cancel();
    saved = null;
    apply(value);
    history.replaceState(null, '', links().fallback);
    selectTab('code');
    analyzeCurrent();
    status('Saved work restored — press Run.');
    void libraryPanel?.opened(value, { record: false });
  });

  // Mount Fragment Kit AI (Ask + Settings + Compare models; shared ai client runs .gpt scripts too)
  aiMount = await mountGPTScriptAi({
    config,
    type,
    urlState: { ...urlState, commit: (doc, options) => urlState.commit(doc, { ...options, run: false }) },
    getSnapshot: snapshot,
    getFingerprint: fingerprint,
    container: $('more'),
    status,
    onModelsChanged: () => void refreshModelSelect(),
    onApply: value => {
      scheduler.cancel();
      stopRun();
      runSuppressed = true;
      apply(value);
      edited();
      scheduler.cancel();
      analyzeCurrent();
      status('AI change accepted — press Run (Ctrl+Enter).');
      void libraryPanel?.opened(value, { record: false });
    },
  });
  await refreshModelSelect();

  async function openURL() {
    aiMount?.cancel();
    navigationError = null;
    const ownRevision = ++navigationRevision;
    urlState.cancel();
    panel.cancelLoad();
    libraryPanel?.cancelLoad();
    scheduler.cancel();
    stopRun();
    activeSession = null;
    saved = null;
    output.clearRun();
    state('idle');
    try {
      const parsed = urlState.parse(location.href);
      recordStep('opened a script', { from: parsed.kind });
      runSuppressed = new URL(location.href).searchParams.get('run') === '0';
      if (parsed?.kind === 'publish') {
        const result = await panel.published(location.hash);
        if (result?.snapshot && result.error) history.replaceState(null, '', urlState.build(result.snapshot).href);
      } else if (parsed.kind === 'source') {
        apply(parsed.doc);
        void libraryPanel?.opened(parsed.doc, { kind: 'link' });
      } else if (parsed.kind === 'example' || parsed.kind === 'none') {
        const sample = parsed.kind === 'example'
          ? GPTScriptExamples.catalog.find(item => item.id === parsed.id)
          : GPTScriptExamples.catalog[0];
        if (!sample) throw new Error('Sample not found. Open the Sample gallery to choose a script.');
        const doc = { src: sample.src, gptscript: { input: sample.input || '', files: sample.files || {}, maxSteps: DEFAULT_MAX_STEPS } };
        apply(doc);
        void libraryPanel?.opened(doc, { record: false });
        if (parsed.kind === 'example') history.replaceState(null, '', links().href);
      }
      if (parsed?.kind === 'cid') {
        await panel.load(parsed.cid);
        // The panel offers the report beside its own message; the first node is the message alone.
        const message = panel.status.firstChild?.textContent ?? '';
        if (ownRevision === navigationRevision && message !== 'Loaded from HashBin.') {
          navigationError = message;
          state('error');
          status(navigationError);
        }
      } else {
        analyzeCurrent();
      }
    } catch (error) {
      if (ownRevision === navigationRevision) {
        navigationError = error.message;
        state('error');
        fail(error, 'Opening the link');
      }
    } finally {
      document.body.dataset.ready = 'true';
    }
  }

  let lastNavigation = location.href;
  const navigate = event => {
    if (event.type === 'hashchange' && event.newURL !== location.href) return;
    if (location.href === lastNavigation) return;
    lastNavigation = location.href;
    void openURL();
  };
  window.addEventListener('hashchange', navigate);
  window.addEventListener('popstate', navigate);

  // The view tabs do this too, so the button waits in More and the header stays one row in wider fonts.
  shell.drawer.body.querySelector('#fk-chrome-toggle').after($('hide-editor'));
  mountPhoneToolbar({ header: shell.header, toolbar: document.querySelector('.toolbar'), menu: shell.drawer.body, keep: '.fk-tabs, #run, #stop' });
  await openURL();

  globalThis.GPTScriptOnline = {
    editor,
    output,
    snapshot,
    run: runScript,
    stop: stopRun,
    selectTab,
    ai: aiMount,
    getParsed: () => lastParsed,
  };
})();
