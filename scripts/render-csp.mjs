import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/* Writes the Content-Security-Policy of each page from fragment-kit.config.json; --check fails if one is stale. */
const root = new URL('../', import.meta.url);

// The editor also starts the tool sandbox, whose bootstrap script is allowed by its hash.
const PAGES = { 'index.html': { sandbox: true }, 'gallery.html': { sandbox: false } };

const META = /(<meta http-equiv="Content-Security-Policy" content=")[^"]*(">)/g;

/** The policy of a page. The config decides which AI hosts it may frame and which sandbox script may run. */
export function contentSecurityPolicy(config, { sandbox }) {
  const hosts = Object.values(config.ai?.deployments ?? {}).filter(({ host }) => host).map(({ host }) => new URL(host).origin);
  const hash = config.sandboxBootstrapHash;
  if (sandbox && !/^sha256-[\w+/]+=*$/.test(hash)) throw new Error('fragment-kit.config.json needs a sandboxBootstrapHash such as sha256-….');
  const directives = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...(sandbox ? [`'${hash}'`] : []), 'blob:', "'wasm-unsafe-eval'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'https:', 'blob:', 'data:', 'http://localhost:*', 'http://127.0.0.1:*'],
    'worker-src': ["'self'", 'blob:'],
    'frame-src': ["'self'", ...new Set(hosts)],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'none'"],
  };
  return Object.entries(directives).map(([name, sources]) => [name, ...sources].join(' ')).join('; ');
}

/** The page with its policy replaced. */
export function withPolicy(html, policy) {
  const { length } = html.match(META) ?? [];
  if (length !== 1) throw new Error(`A page needs one Content-Security-Policy meta element, not ${length ?? 0}.`);
  return html.replace(META, (_, before, after) => before + policy + after);
}

async function render(check) {
  const config = JSON.parse(await fs.readFile(new URL('fragment-kit.config.json', root), 'utf8'));
  const stale = [];
  for (const [name, needs] of Object.entries(PAGES)) {
    const file = new URL(name, root);
    const html = await fs.readFile(file, 'utf8');
    const page = withPolicy(html, contentSecurityPolicy(config, needs));
    if (page === html) continue;
    if (check) stale.push(name);
    else await fs.writeFile(file, page);
  }
  if (stale.length) throw new Error(`The CSP of ${stale.join(' and ')} is not the config's. Run npm run csp, then npm run offline.`);
  console.log('The pages have the CSP that fragment-kit.config.json asks for.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await render(process.argv.includes('--check'));
