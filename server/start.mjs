import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createAI } from './ai/ai.middleware.mjs';
import { createRooms } from './rooms/rooms.middleware.mjs';

try { process.loadEnvFile(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const rooms = createRooms(process.env);
const ai = createAI(process.env,fetch,rooms);
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon', txt: 'text/plain', xml: 'application/xml' };
createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  rooms(req, res, () => ai(req, res, async () => {
    const path = req.url.split('?')[0];
    const legalPage = /^\/(privacy|terms)\/?$/.exec(path);
    const name = path === '/' ? 'index.html' : legalPage ? legalPage[1] + '.html' : path.slice(1);
    const type = types[name.split('.').pop()];
    if (['GET', 'HEAD'].includes(req.method) && typeof type === 'string'
      && /^(assets\/)?[\w-]+\.[\w.-]+$/.test(name)) {
      try {
        const data = await readFile(new URL('../dist/' + name, import.meta.url));
        res.writeHead(200, { 'Content-Type': type });
        return res.end(data);
      } catch { /* missing asset */ }
    }
    res.writeHead(404).end();
  }));
}).listen(Number(process.env.PORT || 8080), '127.0.0.1', () => console.log('SketchSpark listening on loopback'));
