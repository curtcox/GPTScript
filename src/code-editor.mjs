/* The script editor: Ace with the GPTScript mode, and completion of directives and sys.* tools. */

export function createCodeEditor(id) {
  const editor = ace.edit(id);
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

  const completions = GPTScriptLanguage.completions()
    .map(value => ({ caption: value.trim(), value, meta: value.startsWith('sys.') ? 'sys tool' : 'gptscript' }));
  ace.require?.('ace/ext/language_tools')?.setCompleters([{
    getCompletions(...request) { request.at(-1)(null, completions); }, // Ace passes its callback last.
  }]);
  return editor;
}

/** Marks the parser's diagnostics beside their lines. */
export function annotate(editor, diagnostics) {
  editor.session.setAnnotations(diagnostics.map(({ line, column, message, severity }) => ({
    row: Math.max(0, (line || 1) - 1),
    column: column || 0,
    text: message,
    type: severity === 'error' ? 'error' : 'warning',
  })));
}
