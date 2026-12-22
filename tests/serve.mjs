// Small local web server: npm start, then open http://localhost:4173/
import http from 'http'; import fs from 'fs'; import path from 'path';
const root = path.resolve(import.meta.dirname, '..'), T = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', wasm: 'application/wasm', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
http.createServer((q, r) => {
  let f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (f.endsWith('/')) f += 'index.html';
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': T[f.split('.').pop()] || 'text/plain', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r);
}).listen(+process.env.PORT || 4173);
