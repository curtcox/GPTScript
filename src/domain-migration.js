/* Origin recovery draft backup helper for curtcox.github.io/GPTScript -> gptscript.hashbin.page. */
const MAX_BYTES = 12 * 1024 * 1024;
const KEYS = { gptscript: ['gptscriptonline:work'] };

export function validateMigration(payload, slug, app) {
  if (!payload || payload.format !== 'hashbin-origin-migration' || payload.version !== 1 || payload.app !== slug || typeof payload.href !== 'string' || !payload.storage || typeof payload.storage !== 'object' || Array.isArray(payload.storage)) {
    throw new Error('This backup belongs to a different app or has an invalid format.');
  }
  if (JSON.stringify(payload).length > MAX_BYTES) throw new Error('This backup exceeds the 12 MiB migration limit.');
  const source = new URL(payload.href), legacy = new URL(app.legacy);
  if (source.origin !== legacy.origin) throw new Error('Unexpected original app address.');
  const allowed = KEYS[slug] || [];
  for (const [key, value] of Object.entries(payload.storage)) {
    if (!allowed.includes(key) || typeof value !== 'string') throw new Error('Only this app’s drafts and public settings can be restored.');
    const doc = JSON.parse(value);
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('A saved document is invalid.');
  }
  return payload;
}

function download(payload) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: 'application/json' }));
  link.href = url;
  link.download = `${payload.app}-work-backup.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function bootMigration(apps) {
  const match = Object.entries(apps).find(([, app]) => {
    const legacy = new URL(app.legacy);
    return location.origin === legacy.origin && location.pathname.startsWith(legacy.pathname);
  });
  if (!match) return;
  const [name, app] = match;
  const snapshot = () => {
    const storage = {};
    for (const key of KEYS[name] || []) {
      const value = localStorage.getItem(key);
      if (typeof value === 'string') storage[key] = value;
    }
    return validateMigration({ format: 'hashbin-origin-migration', version: 1, app: name, href: location.href, storage }, name, app);
  };
  const notice = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Move saved work';
  notice.append(summary);
  const destination = document.createElement('p');
  destination.textContent = `Download a draft backup or open ${new URL(app.origin).hostname}.`;
  notice.append(destination);
  const backup = document.createElement('button');
  backup.type = 'button';
  backup.textContent = 'Download backup';
  notice.append(backup);
  const problem = document.createElement('p');
  problem.setAttribute('role', 'status');
  notice.append(problem);
  backup.onclick = () => {
    try { download(snapshot()); } catch (error) { problem.textContent = error.message; }
  };
  const mount = () => {
    const menu = document.querySelector('#fk-more-drawer .fk-dialog-body');
    if (!menu) return;
    menu.append(notice);
    document.removeEventListener('click', mount, true);
  };
  mount();
  if (!notice.isConnected) document.addEventListener('click', mount, true);
}

bootMigration({
  gptscript: {
    legacy: 'https://curtcox.github.io/GPTScript/',
    origin: 'https://gptscript.hashbin.page',
  },
});
