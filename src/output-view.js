/* Output pane controller: Graph (SVG + pan/zoom + diagnostics), Run & Chat (streaming trace,
 * inline sys.prompt, Chat: true composer), and Inspect (tool cards + CLI command + Copy Prompt).
 * Renders all model/tool text strictly via textContent; never raw innerHTML. */
(() => {
  // So that a child can be written as `condition && node`.
  const isShown = child => child != null && child !== false && child !== '';

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : String(v));
    }
    node.append(...children.filter(isShown));
    return node;
  }

  // Pieces of the run's trace: preformatted text, a card that stays open, one that folds, and a line.
  const pre = (text, extra = '') => el('pre', { class: `trace-pre ${extra}`.trim(), text });
  const card = (kind, head, ...children) => el('article', { class: `trace-card trace-${kind}` }, el('div', { class: 'trace-head', text: head }), ...children);
  const folded = (kind, summary, text, open = false) => el('details', { class: `trace-card trace-${kind}`, open }, el('summary', { text: summary }), text != null && pre(text));
  const line = text => el('div', { class: 'trace-note', text });

  // Pieces of the inspector.
  const section = (...children) => el('section', { class: 'inspect-card' }, ...children);
  const list = items => el('ul', { class: 'inspect-list' }, ...items.map(text => el('li', { text })));
  const smallButton = (text, onclick) => el('button', { type: 'button', class: 'small-btn', text, onclick });

  const COST_DECIMALS = 4;

  function describeUsage(usage, cost) {
    const parts = [];
    if (usage?.totalTokens != null) parts.push(`${usage.totalTokens} tokens`);
    else if (usage?.outputTokens != null) parts.push(`${usage.inputTokens ?? 0} in / ${usage.outputTokens} out`);
    if (typeof cost === 'number') parts.push(`$${cost.toFixed(COST_DECIMALS)}`);
    return parts.join(' · ');
  }

  // How the view shows each of the runtime's events. An event that is not here is not shown.
  const SHOW = {
    'run-start': (view, { entry, isChat }) => view._trace(`# Run: ${entry}`, line(`Running ${entry}${isChat ? ' (Chat mode)' : ''}…`)),
    note: (view, { text }) => view._trace(`Note: ${text}`, line(text)),
    'context-result': (view, { tool, output }) => view._trace(`## Context: ${tool}\n${output}`, folded('context', `Context · ${tool}`, output)),
    'tool-call'(view, { name, arguments: args }) {
      const text = JSON.stringify(args || {}, null, 2);
      view._trace(`## Tool call: ${name}\n${text}`, folded('tool', `Tool call · ${name}`, text, true));
    },
    'tool-result'(view, { name, output, failed }) {
      const [kind, title] = failed ? ['error', 'Tool error'] : ['result', 'Tool result'];
      view._trace(`### Tool result (${name}):\n${output}`, folded(kind, `${title} · ${name}`, output || '(empty)'));
    },
    'tool-output'(view, { tool, kind, output, stderr }) {
      view._trace(`## ${tool} (${kind})\n${output}`,
        card('answer', `${tool} · ${globalThis.GPTScriptLanguage.shebangLabel(kind)}`, pre(output || '(no output)'), stderr && pre(stderr, 'trace-stderr')));
    },
    'file-change': (view, { action, path, content }) => view._trace(`File ${action}: ${path}`, folded('file', `Workspace ${action} · ${path}`, content)),
    'chat-user': (view, { text }) => view._trace(`## User\n${text}`, card('user', 'You', pre(text))),
    'llm-start'(view, { tool, step, model }) {
      const reply = pre('…');
      view.activeStreamNode = { card: card('answer', `${tool} · Step ${step}${model ? ` (${model})` : ''}`, reply), pre: reply };
      view.traceList.append(view.activeStreamNode.card);
    },
    'llm-delta'(view, { text }) { if (view.activeStreamNode) view.activeStreamNode.pre.textContent = text; },
    'llm-end': (view, event) => view._finishReply(event),
    'run-done'(view, { files }) {
      view.lastOutputFiles = files;
      view.applyFilesBtn.hidden = !Object.keys(files).length;
    },
    error(view, { message, offerSettings }) {
      view.activeStreamNode = null;
      view._trace(`Error: ${message}`, card('error', 'Execution stopped', pre(message), offerSettings && view._modelActions('Open AI Settings')));
    },
  };

  class OutputView {
    constructor(root, { onJumpToLine, onSendChat, onResetChat, onApplyFiles, onCopyPrompt, onOpenAiSettings } = {}) {
      this.root = root;
      this.onJumpToLine = onJumpToLine;
      this.onSendChat = onSendChat;
      this.onResetChat = onResetChat;
      this.onApplyFiles = onApplyFiles;
      this.onCopyPrompt = onCopyPrompt;
      this.onOpenAiSettings = onOpenAiSettings;

      this.graphSvg = '';
      this.panZoom = null;
      this.traceLog = [];
      this.activeStreamNode = null;
      this.lastOutputFiles = null;

      this.tabs = [...root.querySelectorAll('[role="tab"]')];
      this.panels = {
        graph: root.querySelector('#panel-graph'),
        run: root.querySelector('#panel-run'),
        inspect: root.querySelector('#panel-inspect'),
      };
      this.graphStage = root.querySelector('#graph-stage');
      this.diagList = root.querySelector('#diagnostics-list');
      this.traceList = root.querySelector('#run-trace');
      this.chatBar = root.querySelector('#chat-composer');
      this.chatInput = root.querySelector('#chat-input');
      this.chatSend = root.querySelector('#chat-send');
      this.chatReset = root.querySelector('#chat-reset');
      this.inspectBody = root.querySelector('#inspect-body');
      this.applyFilesBtn = root.querySelector('#apply-run-files');

      this._bindTabs();
      this._bindChat();
      this._bindGraphActions();
    }

    _bindTabs() {
      const select = name => this.showView(name);
      this.tabs.forEach((tab, idx) => {
        tab.addEventListener('click', () => select(tab.dataset.view));
        tab.addEventListener('keydown', event => {
          let next = null;
          if (event.key === 'ArrowRight') next = (idx + 1) % this.tabs.length;
          else if (event.key === 'ArrowLeft') next = (idx - 1 + this.tabs.length) % this.tabs.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = this.tabs.length - 1;
          if (next !== null) {
            event.preventDefault();
            this.tabs[next].focus();
            select(this.tabs[next].dataset.view);
          }
        });
      });
    }

    _bindChat() {
      const submit = () => {
        const text = this.chatInput.value.trim();
        if (!text) return;
        this.chatInput.value = '';
        this.onSendChat?.(text);
      };
      this.chatSend?.addEventListener('click', submit);
      this.chatInput?.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          submit();
        }
      });
      this.chatReset?.addEventListener('click', () => this.onResetChat?.());
      this.applyFilesBtn?.addEventListener('click', () => {
        if (this.lastOutputFiles) this.onApplyFiles?.(this.lastOutputFiles);
      });
    }

    _bindGraphActions() {
      this.root.querySelector('#graph-fit')?.addEventListener('click', () => {
        if (this.panZoom) { this.panZoom.resize(); this.panZoom.fit(); this.panZoom.center(); }
      });
      this.root.querySelector('#graph-zoom-in')?.addEventListener('click', () => this.panZoom?.zoomIn());
      this.root.querySelector('#graph-zoom-out')?.addEventListener('click', () => this.panZoom?.zoomOut());
    }

    showView(view) {
      for (const tab of this.tabs) {
        const active = tab.dataset.view === view;
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
      }
      for (const [key, panel] of Object.entries(this.panels)) {
        if (!panel) continue;
        const active = key === view;
        panel.hidden = !active;
        panel.tabIndex = active ? 0 : -1;
      }
      if (view === 'graph' && this.panZoom) {
        requestAnimationFrame(() => {
          try { this.panZoom.resize(); this.panZoom.fit(); this.panZoom.center(); } catch {}
        });
      }
    }

    renderAnalysis(parsed, rawInput, files) {
      if (this.panZoom) {
        try { this.panZoom.destroy(); } catch {}
        this.panZoom = null;
      }

      const graph = globalThis.GPTScriptGraph.renderToolGraph(parsed);
      this.graphSvg = graph.svg;

      // Parse our own escaped SVG document cleanly via DOMParser
      const doc = new DOMParser().parseFromString(graph.svg, 'image/svg+xml');
      const svgEl = document.importNode(doc.documentElement, true);
      svgEl.style.width = '100%';
      svgEl.style.height = '100%';
      this.graphStage.replaceChildren(svgEl);

      for (const node of svgEl.querySelectorAll('.gpt-node')) {
        node.addEventListener('click', () => {
          const line = Number(node.getAttribute('data-line')) || 1;
          this.onJumpToLine?.(line);
        });
      }

      if (typeof globalThis.svgPanZoom === 'function' && graph.nodeCount > 0) {
        try {
          this.panZoom = globalThis.svgPanZoom(svgEl, {
            zoomEnabled: true,
            controlIconsEnabled: false,
            fit: true,
            center: true,
            minZoom: 0.25,
            maxZoom: 4,
          });
        } catch {
          this.panZoom = null;
        }
      }

      // Diagnostics list
      this.diagList.replaceChildren();
      if (!parsed.diagnostics.length) {
        this.diagList.append(el('div', { class: 'diag-ok', text: `✓ ${parsed.tools.length} tool${parsed.tools.length === 1 ? '' : 's'} parsed cleanly · No issues found.` }));
      } else {
        for (const diag of parsed.diagnostics) {
          const item = el('button', {
            type: 'button',
            class: `diag-item diag-${diag.severity}`,
            onclick: () => this.onJumpToLine?.(diag.line || 1),
          },
            el('span', { class: 'diag-badge', text: diag.severity === 'error' ? 'Error' : 'Note' }),
            el('span', { class: 'diag-line', text: `L${diag.line || 1}` }),
            el('span', { class: 'diag-msg', text: diag.message })
          );
          this.diagList.append(item);
        }
      }

      this._renderInspect(parsed, rawInput, files);
    }

    _renderInspect(parsed, rawInput, files) {
      const fileNames = Object.keys(files || {}).sort();
      this.inspectBody.replaceChildren(
        this._commandCard(globalThis.GPTScriptParser.formatCliCommand(parsed, rawInput)),
        ...(fileNames.length ? [section(el('h3', { text: `Starter Workspace Files (${fileNames.length})` }), list(fileNames))] : []),
        ...parsed.tools.map(tool => this._toolCard(tool))
      );
    }

    _commandCard(command) {
      const copy = async () => { try { await navigator.clipboard.writeText(command); } catch {} };
      return section(
        el('div', { class: 'inspect-card-head' },
          el('h3', { text: 'CLI & Dry-Run' }),
          el('div', { class: 'inspect-actions' }, smallButton('Copy prompt', () => this.onCopyPrompt?.()), smallButton('Copy CLI', copy))
        ),
        el('pre', { class: 'inspect-code', text: command })
      );
    }

    _toolCard(tool) {
      const { DIRECTIVES } = globalThis.GPTScriptLanguage;
      const tags = [
        tool.index === 0 && 'Entry',
        ...DIRECTIVES.filter(({ field, value, default: initial }) => value === 'boolean' && tool[field] !== initial).map(({ field, label }) => `${label}: ${tool[field]}`),
        tool.modelName && `Model: ${tool.modelName}`,
        tool.temperature !== null && `Temp: ${tool.temperature}`,
        tool.interpreter && `#!${tool.interpreter}`,
      ].filter(Boolean);
      const params = Object.entries(tool.params).map(([name, description]) => `${name}: ${description || '(no description)'}`);
      const references = DIRECTIVES.filter(({ field, relation }) => relation && tool[field].length);
      return section(
        el('div', { class: 'inspect-card-head' },
          el('h3', { text: tool.displayName }),
          smallButton(`Line ${tool.startLine}`, () => this.onJumpToLine?.(tool.startLine))
        ),
        tool.description && el('p', { class: 'inspect-desc', text: tool.description }),
        tags.length > 0 && el('div', { class: 'inspect-tags' }, ...tags.map(text => el('span', { class: 'pill', text }))),
        params.length > 0 && el('div', { class: 'inspect-section' }, el('strong', { text: 'Parameters:' }), list(params)),
        ...references.map(({ field, label }) => el('p', { class: 'inspect-meta', text: `${label}: ${tool[field].map(ref => ref.raw).join(', ')}` }))
      );
    }

    clearRun() {
      this.traceLog = [];
      this.activeStreamNode = null;
      this.lastOutputFiles = null;
      if (this.applyFilesBtn) this.applyFilesBtn.hidden = true;
      this.setChatActive(false);
      this.traceList.replaceChildren(
        el('div', { class: 'empty-state' },
          el('p', { text: 'Press Run (Ctrl/Cmd+Enter) to execute this script.' }),
          el('p', { class: 'empty-hint', text: 'LLM calls require a connected provider or browser model in AI Settings, or run #!sys.echo / #!node tools directly with zero cost.' }),
          this._modelActions('AI Settings')
        )
      );
    }

    /** What to do without a model: connect one, or take the prompt elsewhere. */
    _modelActions(settingsLabel) {
      return el('div', { class: 'empty-actions' },
        smallButton(settingsLabel, () => this.onOpenAiSettings?.()),
        smallButton('Copy assembled prompt', () => this.onCopyPrompt?.())
      );
    }

    setChatActive(active, busy = false) {
      if (!this.chatBar) return;
      this.chatBar.hidden = !active;
      if (this.chatInput) this.chatInput.disabled = busy;
      if (this.chatSend) this.chatSend.disabled = busy;
    }

    beginRun() {
      this.traceLog = [];
      this.activeStreamNode = null;
      this.lastOutputFiles = null;
      if (this.applyFilesBtn) this.applyFilesBtn.hidden = true;
      this.traceList.replaceChildren();
    }

    appendEvent(event) {
      if (this.traceList.querySelector('.empty-state')) this.traceList.replaceChildren();
      SHOW[event.type]?.(this, event);
      this._scrollBottom();
    }

    /** Adds to what is shown and to the text that Copy and Download give. */
    _trace(text, node) {
      this.traceLog.push(text);
      this.traceList.append(node);
    }

    /** Turns the reply that was streaming into the final one. */
    _finishReply({ tool, text, usage, cost }) {
      const reply = this.activeStreamNode;
      this.activeStreamNode = null;
      if (!reply) return;
      if (globalThis.GPTScriptRuntime.extractToolCalls(text)) {
        reply.card.remove(); // The tool calls are shown on their own.
        return;
      }
      reply.pre.textContent = text || '(empty response)';
      const meta = describeUsage(usage, cost);
      if (meta) reply.card.append(el('div', { class: 'trace-meta', text: meta }));
      this.traceLog.push(`## ${tool}\n${text}`);
    }

    requestInlinePrompt(message, signal) {
      return new Promise((resolve, reject) => {
        const input = el('input', { type: 'text', class: 'prompt-input', 'aria-label': message, placeholder: 'Type your response…' });
        const submitBtn = el('button', { type: 'button', class: 'primary', text: 'Submit' });
        const box = el('div', { class: 'trace-card trace-prompt' },
          el('div', { class: 'trace-head', text: `sys.prompt · ${message}` }),
          el('div', { class: 'prompt-row' }, input, submitBtn)
        );
        const cleanup = () => signal?.removeEventListener('abort', onAbort);
        const onAbort = () => {
          cleanup();
          box.remove();
          reject(signal.reason ?? new Error('Prompt cancelled.'));
        };
        const submit = () => {
          cleanup();
          const val = input.value;
          input.disabled = true;
          submitBtn.disabled = true;
          resolve(val);
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        submitBtn.addEventListener('click', submit);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
        this.traceList.append(box);
        input.focus();
        this._scrollBottom();
      });
    }

    get text() {
      return this.traceLog.join('\n\n');
    }

    _scrollBottom() {
      this.traceList.scrollTop = this.traceList.scrollHeight;
    }
  }

  globalThis.OutputView = OutputView;
})();
