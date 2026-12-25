/* The page around the panes: Fragment Kit's compact header, with this app's name, and its More drawer. */
import { compactShell, createShell } from './kit.mjs';

export function mountPageShell({ config }) {
  const oldHeader = document.querySelector('header');
  oldHeader.remove();
  const shell = createShell({ config });
  const brand = shell.header.querySelector('.fk-brand');
  brand.replaceChildren(...oldHeader.querySelector('.brand').childNodes);
  brand.href = new URL('./', location.href).href;
  shell.toolbar.remove();
  shell.status.remove();
  compactShell({
    header: shell.header,
    toolbar: document.querySelector('.toolbar'),
    status: document.querySelector('body > footer'),
  });
  document.querySelector('.toolbar > #more-toggle')?.remove();
  shell.header.querySelector('.fk-more').id = 'more-toggle';
  const more = document.getElementById('more');
  shell.drawer.body.append(more);
  more.hidden = false;
  return shell;
}
