/* Which panes show: the Code, Output and Inputs tabs, and on wide screens a split with a divider to drag. */
import { mountMobileTabs } from './kit.mjs';

const TABS = [
  { name: 'code', label: 'Code' },
  { name: 'output', label: 'Output' },
  { name: 'input', label: 'Inputs' },
];
const SPLIT = -1; // The tab index while the split shows.

// How much of the width the editor may take, and how far an arrow key moves the divider, in percent.
const EDITOR_WIDTH = { min: 20, max: 80, step: 3 };

const $ = id => document.getElementById(id);

function mountSplitter(onResize) {
  const splitter = $('splitter');

  function setWidth(percent) {
    const width = Math.max(EDITOR_WIDTH.min, Math.min(EDITOR_WIDTH.max, percent));
    document.documentElement.style.setProperty('--editor-width', `${width}%`);
    splitter.setAttribute('aria-valuenow', String(Math.round(width)));
    onResize();
  }

  splitter.onpointerdown = ({ pointerId }) => {
    splitter.setPointerCapture(pointerId);
    splitter.onpointermove = ({ clientX }) => {
      const { left, width } = $('workspace').getBoundingClientRect();
      setWidth(((clientX - left) / width) * 100);
    };
  };
  splitter.onpointerup = () => { splitter.onpointermove = null; };
  splitter.onkeydown = event => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    setWidth(Number(splitter.getAttribute('aria-valuenow')) + direction * EDITOR_WIDTH.step);
  };
}

export function mountLayout({ editor }) {
  const mobile = matchMedia('(max-width:767px)');
  let shown = SPLIT;

  // The inputs sit under the code while both show, and are a pane of their own otherwise.
  const placeInputs = () => (mobile.matches || shown !== SPLIT ? $('workspace') : $('code-pane')).append($('input-pane'));
  placeInputs();
  mobile.addEventListener('change', placeInputs);

  const tabs = mountMobileTabs({
    desktop: true,
    container: document.querySelector('.toolbar'),
    panels: TABS.map(({ name, label }) => ({ label, panel: $(`${name}-pane`) })),
    onChange(index) {
      shown = index;
      placeInputs();
      const tab = TABS[index]?.name;
      document.body.classList.remove('editor-hidden');
      $('hide-editor').textContent = !tab || tab === 'code' ? 'Hide editor' : 'Show editor';
      $('workspace').dataset.tab = tab ?? 'split';
      if (tab === 'input') $('input-pane').querySelector('details').open = true;
      editor.resize();
    },
  });
  const buttons = document.querySelectorAll('.fk-tabs button');
  TABS.forEach(({ name }, index) => {
    buttons[index].id = `${name}-tab`;
    $(`${name}-pane`).setAttribute('aria-labelledby', buttons[index].id);
  });

  const selectTab = name => tabs.select(TABS.findIndex(tab => tab.name === name));
  if (mobile.matches) selectTab('output');
  $('hide-editor').onclick = () => {
    if (tabs.getView() === 'split' || tabs.getView() === 0) selectTab('output');
    else tabs.select('split');
  };

  mountSplitter(() => editor.resize());
  window.addEventListener('resize', () => editor.resize());
  return { selectTab };
}
