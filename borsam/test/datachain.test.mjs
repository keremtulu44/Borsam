// v7.7 veri zinciri testleri: Worker REST → TV → Yahoo → son iyi önbellek (P0/P1/P2-13).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketProvider, quoteAsset, setDataChain } from '../src/yahoo.js';
import { cfgFrom, restCandles, restTool } from '../src/rest.js';

const jsonRes = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
const bars = (n, base = 100) => Array.from({ length: n }, (_, i) => ({
  time: Date.now() - (n - i) * 86_400_000,
  open: base + i, high: base + i + 1, low: base + i - 0.5, close: base + i + 0.25, volume: 1000 + i,
}));
const yahooJson = (closes) => {
  const now = Math.floor(Date.now() / 1000);
  return {
    chart: {
      result: [{
        meta: { regularMarketPrice: closes.at(-1) },
        timestamp: closes.map((_, i) => now - (closes.length - i) * 86400),
        indicators: { quote: [{ open: closes, high: closes.map((c) => c * 1.01), low: closes.map((c) => c * 0.99), close: closes, volume: closes.map(() => 1000) }] },
      }],
      error: null,
    },
  };
};
function stubFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const out = await handler(String(url), init);
    if (out instanceof Response) return out;
    throw new Error(`stub yok: ${url}`);
  };
  return calls;
}
const CFG = { base: 'https://w.test', token: 'tok' };

test('cfgFrom: adres/token yoksa null (açılışta sıfır istek garantisi)', () => {
  assert.equal(cfgFrom({ mcp: { url: '', token: '' } }), null);
  assert.equal(cfgFrom({ mcp: { url: 'https://w.test/', token: 't' } }).base, 'https://w.test');
  assert.equal(cfgFrom(null), null);
});

test('zincir: worker REST birincil — Yahoo\'ya gidilmez', async () => {
  setDataChain(CFG);
  const calls = stubFetch((url) => {
    if (url.startsWith('https://w.test/api/candles/')) return jsonRes({ ok: true, data: { candles: bars(5, 200) }, meta: {} });
    return null;
  });
  const got = await new MarketProvider('BIST').getBars('THYAO', 'D', { limit: 5 });
  assert.equal(got.length, 5);
  assert.equal(got[0].close, 200.25);
  assert.ok(calls.every((c) => c.url.startsWith('https://w.test/')), `yalnız worker çağrılmalı: ${calls.map((c) => c.url).join(', ')}`);
  setDataChain(null);
});

test('zincir: worker düşerse Yahoo devreye girer', async () => {
  setDataChain(CFG);
  const calls = stubFetch((url) => {
    if (url.includes('finance.yahoo.com')) return jsonRes(yahooJson([10, 11, 12, 13]));
    return null; // worker + TV halkaları düşsün
  });
  const got = await new MarketProvider('FX').getBars('USDTRY', 'D', { limit: 4 });
  assert.ok(got.length >= 3, `Yahoo barları gelmeli (${got.length})`);
  assert.equal(got.at(-1).close, 13);
  assert.ok(calls.some((c) => c.url.includes('finance.yahoo.com')));
  setDataChain(null);
});

test('tek-uçan-istek: eşzamanlı aynı getBars tek worker çağrısı yapar', async () => {
  setDataChain(CFG);
  let hits = 0;
  stubFetch(async (url) => {
    if (url.startsWith('https://w.test/api/candles/')) {
      hits++;
      await new Promise((r) => setTimeout(r, 30));
      return jsonRes({ ok: true, data: { candles: bars(4, 300) }, meta: {} });
    }
    return null;
  });
  const p = new MarketProvider('BIST');
  const [a, b] = await Promise.all([
    p.getBars('ASELS', 'D', { limit: 4 }),
    p.getBars('ASELS', 'D', { limit: 4 }),
  ]);
  assert.equal(a.length, 4);
  assert.equal(b.length, 4);
  assert.equal(hits, 1);
  setDataChain(null);
});

test('zincir: hepsi düşerse son iyi önbellek döner', async () => {
  setDataChain(null);
  stubFetch((url) => (url.includes('finance.yahoo.com') ? jsonRes(yahooJson([20, 21, 22, 23, 24, 25])) : null));
  const warm = await new MarketProvider('BIST').getBars('GARAN', 'D', { limit: 6 });
  assert.ok(warm.length >= 3, `ısıtma barları (${warm.length})`);
  stubFetch(() => null); // her şey düşsün
  const got = await new MarketProvider('BIST').getBars('GARAN', 'D', { limit: 3 });
  assert.equal(got.length, 3);
  assert.equal(got.at(-1).close, warm.at(-1).close);
});

test('kota zinciri: worker /api/quote birincil', async () => {
  setDataChain(CFG);
  stubFetch((url) => {
    if (url.startsWith('https://w.test/api/quote/')) {
      return jsonRes({ ok: true, data: { price: 321.5, changePct: 2.25, asOf: new Date().toISOString() }, meta: {} });
    }
    return null;
  });
  const q = await quoteAsset('BIST:EREGL');
  assert.equal(q.price, 321.5);
  assert.equal(q.change, 2.25);
  setDataChain(null);
});

test('kota zinciri: worker düşerse TV tarayıcı kotası', async () => {
  setDataChain(CFG);
  stubFetch((url) => {
    if (url.includes('scanner.tradingview.com')) {
      return jsonRes({ data: [{ s: 'BIST:SISE', d: [175.25, 1.75, 170, 176, 169, 5000] }] });
    }
    return null; // worker kotası + worker TV kotası düşsün
  });
  const q = await quoteAsset('BIST:SISE');
  assert.equal(q.price, 175.25);
  assert.equal(q.change, 1.75);
  setDataChain(null);
});

test('restCandles: ETag gönderilir, 304 notModified döner (P2-13)', async () => {
  const seen = [];
  let first = true;
  stubFetch((url, init) => {
    if (url.startsWith('https://w.test/api/candles/')) {
      if (first) { first = false; return jsonRes({ ok: true, data: { candles: bars(3, 50) }, meta: {} }, 200, { ETag: 'W/"e1"' }); }
      seen.push(init.headers?.['If-None-Match'] ?? null);
      return new Response(null, { status: 304, headers: { ETag: 'W/"e1"' } });
    }
    return null;
  });
  const r1 = await restCandles(CFG, 'TEST:ETAG', 'D', 3);
  assert.equal(r1.notModified, false);
  assert.equal(r1.bars.length, 3);
  const r2 = await restCandles(CFG, 'TEST:ETAG', 'D', 3);
  assert.equal(r2.notModified, true);
  assert.equal(r2.bars, null);
  assert.equal(seen[0], 'W/"e1"');
});

test('restTool: zarf data döner; isError kod ile fırlatılır', async () => {
  stubFetch((url) => {
    if (url.startsWith('https://w.test/mcp')) {
      return jsonRes({
        jsonrpc: '2.0', id: 1,
        result: { isError: false, content: [{ type: 'text', text: JSON.stringify({ ok: true, data: { score: 55 }, meta: { budget: { read: 1 } } }) }] },
      });
    }
    return null;
  });
  const d = await restTool(CFG, 'get_scorecard', { symbol: 'BIST:THYAO' });
  assert.equal(d.score, 55);

  stubFetch((url) => {
    if (url.startsWith('https://w.test/mcp')) {
      return jsonRes({
        jsonrpc: '2.0', id: 1,
        result: { isError: true, content: [{ type: 'text', text: JSON.stringify({ ok: false, data: null, error: { code: 'bad_rule', message: 'Kural geçersiz' }, meta: {} }) }] },
      });
    }
    return null;
  });
  await assert.rejects(restTool(CFG, 'test_signal', { symbol: 'BIST:THYAO', rule: 'x' }), (e) => e.code === 'bad_rule');
});
