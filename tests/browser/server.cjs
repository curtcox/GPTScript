const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.gpt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function createServer() {
  let base = '';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.join(root, rel);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    let data = served(file);
    if (path.basename(file) === 'offline-assets.js' && path.dirname(file) === root) {
      data = Buffer.from(testManifest());
    }
    res.writeHead(200, {
      'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
  });

  function served(file) {
    let data = fs.readFileSync(file);
    if (path.basename(file) === 'index.html' && base) {
      data = Buffer.from(data.toString().replace("connect-src 'self' https:", "connect-src 'self' https: " + base));
    }
    return data;
  }

  function testManifest() {
    delete require.cache[require.resolve('../../offline-assets.js')];
    const manifest = require('../../offline-assets.js');
    const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
    const hashes = {};
    for (const asset of manifest.assets) {
      hashes[asset] = /^https?:/.test(asset) ? manifest.hashes[asset] : sha(served(path.join(root, asset)));
    }
    const version = manifest.version + '-fixture-' + sha(JSON.stringify(hashes)).slice(0, 12);
    return 'const OfflineAssets = ' + JSON.stringify({ ...manifest, version, hashes }) + ';\nif (typeof module !== "undefined") module.exports = OfflineAssets;\nelse globalThis.OfflineAssets = OfflineAssets;\n';
  }

  return {
    server,
    async start(port = Number(process.env.PORT) || 0) {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
      });
      base = 'http://127.0.0.1:' + server.address().port;
      return base;
    },
  };
}

module.exports = { createServer };
if (require.main === module) {
  createServer().start().then(console.log).catch(err => {
    console.error(err);
    process.exitCode = 1;
  });
}
