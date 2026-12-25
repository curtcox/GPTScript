/* The Download dialog: a button for each file, off while there is nothing to put in it. */
import { recordStep, showFailure } from './kit.mjs';

export function mountDownloads({ output, getSource, getFiles }) {
  const $ = id => document.getElementById(`download-${id}`);
  const { download, svgToPng } = GPTScriptExport;

  const formats = {
    source: { ready: () => true, save: () => download(getSource(), 'script.gpt', 'text/plain;charset=utf-8') },
    trace: { ready: () => output.text, save: () => download(output.text, 'trace.md', 'text/markdown;charset=utf-8') },
    svg: { ready: () => output.graphSvg, save: () => download(output.graphSvg, 'tool-graph.svg', 'image/svg+xml') },
    png: {
      ready: () => output.graphSvg,
      async save() {
        try {
          download(await svgToPng(output.graphSvg), 'tool-graph.png', 'image/png');
        } catch (error) {
          showFailure($('status'), error, { doing: 'Exporting the graph as PNG' });
        }
      },
    },
    files: { ready: () => Object.keys(getFiles()).length, save: () => download(JSON.stringify(getFiles(), null, 2), 'workspace-files.json', 'application/json') },
  };

  for (const [format, { save }] of Object.entries(formats)) {
    $(format).onclick = () => {
      recordStep('downloaded', { format });
      void save();
    };
  }

  const dialog = $('dialog');
  dialog.addEventListener('close', () => { dialog.returnValue = ''; });
  $('open').onclick = () => {
    for (const [format, { ready }] of Object.entries(formats)) $(format).disabled = !ready();
    $('status').textContent = '';
    dialog.showModal();
  };
}
