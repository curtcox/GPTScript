/* Offers a backup of the saved draft on the recovery origin, to move it to the canonical one. */
import { config } from './fragment-config.mjs';

const MAX_MIB = 12;
const KEYS = { [config.slug]: [`${config.storagePrefix}:work`] };

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isBackupOf = (payload, slug) => isRecord(payload)
  && payload.format === 'hashbin-origin-migration' && payload.version === 1 && payload.app === slug
  && typeof payload.href === 'string' && isRecord(payload.storage);

export function validateMigration(payload, slug, app) {
  if (!isBackupOf(payload, slug)) throw new Error('This backup belongs to a different app or has an invalid format.');
  if (JSON.stringify(payload).length > MAX_MIB * 1024 * 1024) throw new Error(`This backup exceeds the ${MAX_MIB} MiB migration limit.`);
  const source = new URL(payload.href), legacy = new URL(app.legacy);
  if (source.origin !== legacy.origin) throw new Error('Unexpected original app address.');
  const allowed = KEYS[slug] || [];
  for (const [key, value] of Object.entries(payload.storage)) {
    if (!allowed.includes(key) || typeof value !== 'string') throw new Error('Only this app’s drafts and public settings can be restored.');
    if (!isRecord(JSON.parse(value))) throw new Error('A saved document is invalid.');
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

bootMigration({ [config.slug]: { legacy: config.recoveryOrigin, origin: config.canonicalOrigin } });
