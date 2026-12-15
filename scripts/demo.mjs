// The real screen with made-up data. No Cloudflare account and no login. Only this computer can open it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeZone } from '../public/js/tz.js';
import { demoData } from './demo-data.mjs';

const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT) || 8788;
const ZONE = process.env.TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone;
if (!setTimeZone(ZONE)) {
  console.error('TIMEZONE is not a known time zone name. Example: TIMEZONE=Europe/London npm run demo');
  process.exit(1);
}
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
// The same content rules as the real site, so a page that breaks them fails here too.
const csp = /Content-Security-Policy: (.+)/.exec(await readFile(join(ROOT, '_headers'), 'utf8'))[1];

createServer(async (req, res) => {
  const send = (status, type, body) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Security-Policy': csp });
    res.end(body);
  };
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (path === '/api/data') return send(200, 'application/json', JSON.stringify(demoData(Date.now(), ZONE)));
    const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
    if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) return send(404, 'text/plain', 'Not found');
    send(200, TYPES[extname(file)] || 'application/octet-stream', await readFile(file));
  } catch {
    send(404, 'text/plain', 'Not found');
  }
}).listen(PORT, '127.0.0.1', () => console.log('Demo with made-up events: http://localhost:' + PORT));
