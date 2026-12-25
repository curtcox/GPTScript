/* Output pane controller: Graph (SVG + pan/zoom + diagnostics), Run & Chat (streaming trace,
 * inline sys.prompt, Chat: true composer), and Inspect (tool cards + CLI command + Copy Prompt).
 * Renders all model/tool text strictly via textContent; never raw innerHTML. */
(() => {
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const child of children) {
      if (child != null && child !== false) node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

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
      this.inspectBody.replaceChildren();
      const cli = globalThis.GPTScriptParser.formatCliCommand(parsed, rawInput);
      const cliCard = el('section', { class: 'inspect-card' },
        el('div', { class: 'inspect-card-head' },
          el('h3', { text: 'CLI & Dry-Run' }),
          el('div', { class: 'inspect-actions' },
            el('button', { type: 'button', class: 'small-btn', text: 'Copy prompt', onclick: () => this.onCopyPrompt?.() }),
            el('button', {
              type: 'button',
              class: 'small-btn',
              text: 'Copy CLI',
              onclick: async () => {
                try { await navigator.clipboard.writeText(cli); } catch {}
              },
            })
          )
        ),
        el('pre', { class: 'inspect-code', text: cli })
      );
      this.inspectBody.append(cliCard);

      const fileCount = Object.keys(files || {}).length;
      if (fileCount) {
        const fileCard = el('section', { class: 'inspect-card' },
          el('h3', { text: `Starter Workspace Files (${fileCount})` }),
          el('ul', { class: 'inspect-list' }, ...Object.keys(files).sort().map(name => el('li', { text: name })))
        );
        this.inspectBody.append(fileCard);
      }

      for (const tool of parsed.tools || []) {
        const meta = [];
        if (tool.index === 0) meta.push('Entry');
        const { DIRECTIVES } = globalThis.GPTScriptLanguage;
        for (const { field, label, value, default: initial } of DIRECTIVES) {
          if (value === 'boolean' && tool[field] !== initial) meta.push(`${label}: ${tool[field]}`);
        }
        if (tool.modelName) meta.push(`Model: ${tool.modelName}`);
        if (tool.temperature !== null) meta.push(`Temp: ${tool.temperature}`);
        if (tool.kind !== 'prompt') meta.push(`#!${tool.interpreter}`);

        const paramEntries = Object.entries(tool.params || {});
        const card = el('section', { class: 'inspect-card' },
          el('div', { class: 'inspect-card-head' },
            el('h3', { text: tool.displayName }),
            el('button', { type: 'button', class: 'small-btn', text: `Line ${tool.startLine}`, onclick: () => this.onJumpToLine?.(tool.startLine) })
          ),
          tool.description ? el('p', { class: 'inspect-desc', text: tool.description }) : null,
          meta.length ? el('div', { class: 'inspect-tags' }, ...meta.map(m => el('span', { class: 'pill', text: m }))) : null,
          paramEntries.length ? el('div', { class: 'inspect-section' },
            el('strong', { text: 'Parameters:' }),
            el('ul', { class: 'inspect-list' }, ...paramEntries.map(([k, v]) => el('li', { text: `${k}: ${v || '(no description)'}` })))
          ) : null,
          ...DIRECTIVES.filter(({ field, relation }) => relation && tool[field].length)
            .map(({ field, label }) => el('p', { class: 'inspect-meta', text: `${label}: ${tool[field].map(ref => ref.raw).join(', ')}` }))
        );
        this.inspectBody.append(card);
      }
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
          el('div', { class: 'empty-actions' },
            el('button', { type: 'button', class: 'small-btn', text: 'AI Settings', onclick: () => this.onOpenAiSettings?.() }),
            el('button', { type: 'button', class: 'small-btn', text: 'Copy assembled prompt', onclick: () => this.onCopyPrompt?.() })
          )
        )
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

      if (event.type === 'run-start') {
        this.traceLog.push(`# Run: ${event.entry}`);
        this.traceList.append(el('div', { class: 'trace-note', text: `Running ${event.entry}${event.isChat ? ' (Chat mode)' : ''}…` }));
        return;
      }

      if (event.type === 'note') {
        this.traceLog.push(`Note: ${event.text}`);
        this.traceList.append(el('div', { class: 'trace-note', text: event.text }));
        return;
      }

      if (event.type === 'context-result') {
        this.traceLog.push(`## Context: ${event.tool}\n${event.output}`);
        const details = el('details', { class: 'trace-card trace-context' },
          el('summary', { text: `Context · ${event.tool}` }),
          el('pre', { class: 'trace-pre', text: event.output })
        );
        this.traceList.append(details);
        return;
      }

      if (event.type === 'tool-call') {
        const argText = JSON.stringify(event.arguments || {}, null, 2);
        this.traceLog.push(`## Tool call: ${event.name}\n${argText}`);
        const details = el('details', { class: 'trace-card trace-tool', open: true },
          el('summary', { text: `Tool call · ${event.name}` }),
          el('pre', { class: 'trace-pre', text: argText })
        );
        this.traceList.append(details);
        this._scrollBottom();
        return;
      }

      if (event.type === 'tool-result') {
        this.traceLog.push(`### Tool result (${event.name}):\n${event.output}`);
        const details = el('details', { class: `trace-card ${event.failed ? 'trace-error' : 'trace-result'}` },
          el('summary', { text: `${event.failed ? 'Tool error' : 'Tool result'} · ${event.name}` }),
          el('pre', { class: 'trace-pre', text: String(event.output || '(empty)') })
        );
        this.traceList.append(details);
        this._scrollBottom();
        return;
      }

      if (event.type === 'tool-output') {
        this.traceLog.push(`## ${event.tool} (${event.kind})\n${event.output}`);
        const card = el('article', { class: 'trace-card trace-answer' },
          el('div', { class: 'trace-head', text: `${event.tool} · ${globalThis.GPTScriptLanguage.shebangLabel(event.kind)}` }),
          el('pre', { class: 'trace-pre', text: event.output || '(no output)' }),
          event.stderr ? el('pre', { class: 'trace-pre trace-stderr', text: event.stderr }) : null
        );
        this.traceList.append(card);
        this._scrollBottom();
        return;
      }

      if (event.type === 'file-change') {
        this.traceLog.push(`File ${event.action}: ${event.path}`);
        const card = el('details', { class: 'trace-card trace-file' },
          el('summary', { text: `Workspace ${event.action} · ${event.path}` }),
          event.content != null ? el('pre', { class: 'trace-pre', text: event.content }) : null
        );
        this.traceList.append(card);
        this._scrollBottom();
        return;
      }

      if (event.type === 'chat-user') {
        this.traceLog.push(`## User\n${event.text}`);
        this.traceList.append(el('article', { class: 'trace-card trace-user' },
          el('div', { class: 'trace-head', text: 'You' }),
          el('pre', { class: 'trace-pre', text: event.text })
        ));
        this._scrollBottom();
        return;
      }

      if (event.type === 'llm-start') {
        const pre = el('pre', { class: 'trace-pre', text: '…' });
        const card = el('article', { class: 'trace-card trace-answer' },
          el('div', { class: 'trace-head', text: `${event.tool} · Step ${event.step}${event.model ? ` (${event.model})` : ''}` }),
          pre
        );
        this.activeStreamNode = { card, pre };
        this.traceList.append(card);
        this._scrollBottom();
        return;
      }

      if (event.type === 'llm-delta') {
        if (this.activeStreamNode) {
          this.activeStreamNode.pre.textContent = event.text;
          this._scrollBottom();
        }
        return;
      }

      if (event.type === 'llm-end') {
        const isToolCallJson = Boolean(globalThis.GPTScriptRuntime?.extractToolCalls(event.text));
        if (this.activeStreamNode) {
          if (isToolCallJson) {
            // Collapse raw JSON tool-call dispatch since the formatted tool-call card follows
            this.activeStreamNode.card.remove();
          } else {
            this.activeStreamNode.pre.textContent = event.text || '(empty response)';
            const metaParts = [];
            if (event.usage?.totalTokens != null) metaParts.push(`${event.usage.totalTokens} tokens`);
            else if (event.usage?.outputTokens != null) metaParts.push(`${event.usage.inputTokens ?? 0} in / ${event.usage.outputTokens} out`);
            if (typeof event.cost === 'number') metaParts.push(`$${event.cost.toFixed(4)}`);
            if (metaParts.length) {
              this.activeStreamNode.card.append(el('div', { class: 'trace-meta', text: metaParts.join(' · ') }));
            }
            this.traceLog.push(`## ${event.tool}\n${event.text}`);
          }
          this.activeStreamNode = null;
        }
        this._scrollBottom();
        return;
      }

      if (event.type === 'run-done') {
        this.lastOutputFiles = event.files || null;
        if (this.applyFilesBtn && event.files && Object.keys(event.files).length > 0) {
          this.applyFilesBtn.hidden = false;
        }
        return;
      }

      if (event.type === 'error') {
        this.activeStreamNode = null;
        this.traceLog.push(`Error: ${event.message}`);
        const card = el('article', { class: 'trace-card trace-error' },
          el('div', { class: 'trace-head', text: 'Execution stopped' }),
          el('pre', { class: 'trace-pre', text: event.message })
        );
        if (event.offerSettings) {
          card.append(el('div', { class: 'empty-actions' },
            el('button', { type: 'button', class: 'small-btn', text: 'Open AI Settings', onclick: () => this.onOpenAiSettings?.() }),
            el('button', { type: 'button', class: 'small-btn', text: 'Copy assembled prompt', onclick: () => this.onCopyPrompt?.() })
          ));
        }
        this.traceList.append(card);
        this._scrollBottom();
      }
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
