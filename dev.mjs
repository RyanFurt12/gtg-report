// Local: npm run dev (nesta pasta) → http://localhost:4870 (PORT=... para trocar).
// Faz o papel da Vercel: serve dist/ e entrega POST /api/check para a mesma função de api/check.mjs.
// Refaz o build a cada carregamento da página, então mudança em public/ ou cliente novo aparece com um F5.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { build, DIST } from './build.mjs';
import { OPTIONS, POST } from './api/check.mjs';

const PORT = Number(process.env.PORT ?? 4870);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try {
    if (path === '/api/check') {
      const handler = { OPTIONS, POST }[req.method];
      if (!handler) { res.writeHead(405); return res.end(); }
      let body = '';
      for await (const chunk of req) body += chunk;
      const r = await handler(new Request(`http://localhost${path}`, { method: req.method, headers: req.headers, body: body || undefined }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(await r.text());
    }
    if (path === '/') await build();
    const file = normalize(join(DIST, path === '/' ? 'index.html' : path));
    if (!file.startsWith(DIST)) throw Object.assign(new Error(), { code: 'ENOENT' });
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' || e.code === 'EISDIR' ? 404 : 500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(e.code === 'ENOENT' || e.code === 'EISDIR' ? 'Não encontrado' : String(e.message));
  }
}).listen(PORT, async () => {
  console.log(`dist/ pronto: ${await build()} clientes cadastrados`);
  console.log(`GTG Symple Report em http://localhost:${PORT}`);
});
