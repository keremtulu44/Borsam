// Yalnızca önizleme içindir: www klasörünü sunar, grafik isteklerini Yahoo'ya iletir.
// AI vekili: AI_BASE_URL + AI_API_KEY ortam değişkenleri varsa /ai/* isteklerini vekiller
// (anahtar sunucuda kalır, tarayıcıya gitmez). Android uygulaması bu dosyayı kullanmaz.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { validateYahooPath } from './src/yahoo-path.js';

const ROOT = new URL('./www/', import.meta.url).pathname, PORT = process.env.PORT || 8080;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
// İzinli Yahoo sembolleri: BIST hisseleri (.IS) + altın/gümüş vadeli + döviz çiftleri.
const SYMBOL = /^([A-Z0-9]{4,6}\.IS|GC=F|SI=F|USDTRY=X|EURTRY=X)$/;
const AI_BASE = (process.env.AI_BASE_URL ?? '').replace(/\/+$/, '');
const AI_KEY = process.env.AI_API_KEY ?? '';

async function aiProxy(req, res, path) {
  if (!AI_BASE) { res.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'AI vekili kapalı (sunucuda AI_BASE_URL/AI_API_KEY yok).', code: 'ai_proxy_off' } })); return; }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const headers = { 'Content-Type': 'application/json' };
  if (AI_KEY) headers.Authorization = `Bearer ${AI_KEY}`;
  const r = await fetch(AI_BASE + path, { method: req.method, headers, body: body.length ? body : undefined });
  res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') ?? 'text/event-stream', 'Cache-Control': 'no-store' });
  if (r.body) { for await (const c of r.body) res.write(c); }
  res.end();
}

createServer(async (req, res) => {
  try {
    if (req.url === '/ai/status') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ configured: Boolean(AI_BASE) }));
      return;
    }
    if (req.url.startsWith('/ai/healthz') || req.url.startsWith('/ai/v1/ask') || req.url.startsWith('/ai/v1/chat/completions') || req.url.startsWith('/ai/v1/models')) {
      await aiProxy(req, res, req.url.slice(3));
      return;
    }
    if (req.url.startsWith('/yahoo/')) {
      const path = req.url.slice(6);
      if (!validateYahooPath(path)) { res.writeHead(400).end(); return; }
      const m = path.match(/^\/v8\/finance\/chart\/([^?]+)\?/);
      const sym = m ? decodeURIComponent(m[1]) : '';
      if (!m || !SYMBOL.test(sym)) { res.writeHead(400).end(); return; }
      const r = await fetch('https://query1.finance.yahoo.com' + path, { headers: { 'User-Agent': 'Borsam/1.0' }, signal: AbortSignal.timeout(15000) });
      res.writeHead(r.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(await r.text());
      return;
    }
    const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(body);
  } catch (e) { res.writeHead(e.code === 'ENOENT' ? 404 : 502).end(); }
}).listen(PORT, '0.0.0.0', () => console.log('hazır: ' + PORT));
