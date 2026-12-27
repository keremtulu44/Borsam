import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/commands.js';
import { findAsset, assetsMentioned, storageKeyOf, ALL_ASSETS } from '../src/assets.js';
import { gramFrom, aggregate, toRawBars, barsOf, quoteAsset } from '../src/yahoo.js';
import * as A from '../src/analysis.js';
import { makeAlert, normalizeAlert, isTriggered, checkAlerts } from '../src/alerts.js';
import { ask, clearCache, createAskParser, parseAskStream, dailyLimitWaitMs, parseRetryAfter, AIProblem, pickModel } from '../src/ai.js';

const enc = new TextEncoder();
const sse = (events) => new Response(new ReadableStream({
  start(c) { for (const e of events) c.enqueue(enc.encode(typeof e === 'string' ? e : `data: ${JSON.stringify(e)}\n\n`)); c.close(); },
}), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
const doneEv = (text = 'Tamam.') => ({ status: 'done', text, model: 'fleet/model', elapsed: 1.2, id: 'req_1' });
const errBody = (message, code = null) => JSON.stringify({ error: { message, type: 'x', param: null, code } });
function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: String(url), opts, body: opts.body ? JSON.parse(opts.body) : null });
    if (String(url).endsWith('/healthz')) return new Response('ok', { status: 200 });
    return handler(calls.filter((c) => c.url.endsWith('/v1/ask')).length, calls.at(-1));
  };
  fn.calls = calls;
  fn.askCalls = () => calls.filter((c) => c.url.endsWith('/v1/ask'));
  return fn;
}
const SET = { url: 'https://servis.onrender.com', key: 'ask-anahtar', apiMode: 'ask' };

test('varlık kataloğu: BIST + altın/gümüş/döviz, kimlikler tekil', () => {
  assert.equal(findAsset('GRAMALTIN').id, 'EMTIA:GRAMALTIN');
  assert.equal(findAsset('emtia:gramaltin').currency, 'TRY');
  assert.equal(findAsset('USDTRY').yahoo, 'USDTRY=X');
  assert.equal(findAsset('GUMUS').yahoo, 'SI=F');
  assert.equal(findAsset('THYAO').id, 'BIST:THYAO');
  assert.equal(new Set(ALL_ASSETS.map((a) => a.id)).size, ALL_ASSETS.length);
  assert.equal(storageKeyOf('BIST:THYAO'), 'THYAO'); // eski çizimler taşınır
  assert.equal(storageKeyOf('FX:USDTRY'), 'FX_USDTRY');
});

test('Türkçe varlık komutları', () => {
  const act = (t) => parse(t).actions.map((a) => [a.type, a.tool ?? a.id ?? a.ticker ?? a.tf].filter(Boolean).join(':')).join(' ');
  assert.equal(act('altın aç'), 'asset:EMTIA:GRAMALTIN');
  assert.equal(act('ons altın günlük'), 'asset:EMTIA:ONSALTIN timeframe:D');
  assert.equal(act('dolar'), 'asset:FX:USDTRY');
  assert.equal(act('gümüşe destek çiz'), 'asset:EMTIA:GUMUS draw:destek');
  assert.equal(act('USDTRY 4 saatlik'), 'asset:FX:USDTRY timeframe:240');
  const cmp = parse('altın ve gümüşü karşılaştır');
  assert.equal(cmp.actions[0].id, 'EMTIA:GRAMALTIN'); assert.equal(cmp.ask, true);
  assert.deepEqual(assetsMentioned('altın ve gümüşü karşılaştır'), ['EMTIA:GRAMALTIN', 'EMTIA:GUMUS']);
  const m = parse('piyasayı özetle');
  assert.equal(m.actions[0].type, 'market_summary'); assert.equal(m.market, true);
});

test('gram altın sentezi: ons x kur / 31,1034768', () => {
  const t0 = Date.UTC(2026, 11, 21), D = 864e5;
  const ons = [0, 1, 2].map((i) => ({ time: t0 + i * D, open: 3103.4768, high: 3200, low: 3000, close: 3103.4768, volume: 1 }));
  const fx = [0, 1, 2].map((i) => ({ time: t0 + i * D, open: 1, high: 1, low: 1, close: 31.1034768, volume: 0 }));
  const g = gramFrom(ons, fx, 'D');
  assert.equal(g.length, 3);
  assert.ok(Math.abs(g[0].close - 3103.4768) < 0.01, String(g[0].close));
  assert.ok(g.every((b, i) => !i || b.time > g[i - 1].time));
});

test('ham mumlar + saatlik birleştirme', () => {
  const j = { chart: { result: [{ timestamp: [0, 3600], indicators: { quote: [{ open: [1, 2], high: [3, 4], low: [0.5, 1.5], close: [2, 3], volume: [5, 6] }] } }] } };
  const raw = toRawBars(j); assert.equal(raw.length, 2); assert.equal(raw[0].close, 2);
  const agg = aggregate(raw, '240');
  assert.equal(agg.length, 1); assert.equal(agg[0].volume, 11); assert.equal(agg[0].high, 4);
});

test('EMA / MACD / Bollinger / performans', () => {
  const up = Array.from({ length: 80 }, (_, i) => 100 + i);
  assert.ok(A.emaSeries(up, 10).at(-1) > up[30]);
  const m = A.macd(up); assert.ok(m.macd > 0 && m.hist > -5);
  const flat = A.bollinger(Array(30).fill(50));
  assert.equal(flat.genislikYuzde, 0); assert.equal(flat.konum, 0.5);
  const b2 = A.bollinger([...Array(19).fill(10), 12]);
  assert.ok(b2.konum > 0.5 && b2.ust > b2.orta);
  const p = A.performance([{ close: 100 }, { close: 110 }, { close: 99 }]);
  assert.equal(p.gunluk, -10);
  // facts yeni alanları taşır ve az veride patlamaz
  const wave = Array.from({ length: 120 }, (_, i) => ({ time: i * 864e5, open: 100, high: 102, low: 98, close: 100 + Math.sin(i / 5) * 5, volume: 1 }));
  const f = A.facts(wave);
  assert.ok('macd' in f && 'bollinger' in f && 'performans' in f);
  A.facts(wave.slice(0, 6));
});

test('alarm kuralları', () => {
  const a = makeAlert({ assetId: 'FX:USDTRY', condition: 'above', price: 55 });
  assert.ok(isTriggered(a, 55) && !isTriggered(a, 54.9));
  const b = makeAlert({ assetId: 'EMTIA:GRAMALTIN', condition: 'below', price: 6000 });
  const { fired, remaining } = checkAlerts([a, b], { 'FX:USDTRY': 56, 'EMTIA:GRAMALTIN': 6100 });
  assert.equal(fired.length, 1); assert.equal(remaining.length, 1);
  assert.equal(makeAlert({ assetId: 'X', condition: 'above', price: -1 }), null);
  assert.equal(makeAlert({ assetId: 'X', condition: 'above', price: Infinity }), null);
});

test('yedekten gelen alarm kayıtları sıkı normalize edilir', () => {
  const valid = normalizeAlert({ id: 'al_test', assetId: 'BIST:THYAO', condition: 'above', price: '123.45', createdAt: 123 }, {
    isAssetValid: (id) => id === 'BIST:THYAO',
  });
  assert.equal(valid.id, 'al_test');
  assert.equal(valid.price, 123.45);
  assert.equal(valid.createdAt, 123);
  assert.equal(normalizeAlert({ assetId: 'BIST:THYAO', condition: 'sideways', price: 10 }), null);
  assert.equal(normalizeAlert({ assetId: 'BIST:THYAO', condition: 'below', price: Infinity }), null);
  assert.equal(normalizeAlert({ assetId: 'BIST:UNKNOWN', condition: 'below', price: 10 }, { isAssetValid: () => false }), null);
  assert.equal(isTriggered({ condition: 'sideways', price: 10 }, 5), false);
});

test('SSE ayrıştırıcı: wait/done, data olmayan satır yok sayılır, parçalı besleme', () => {
  const waits = [];
  const p = createAskParser((e) => waits.push(e));
  assert.equal(p.feed('event: ping\n: comment\ndata: {"status":"wait","elapsed":30}\n'), null);
  p.feed('\ndata: {"status":"done","text":"Bitti","id":"req_9"}\n');
  assert.equal(p.done.status, 'done'); assert.equal(p.done.text, 'Bitti');
  assert.equal(waits.length, 1);
  const bad = parseAskStream('data: {"status":"problem","id":"req_x"}\n');
  assert.equal(bad.final.status, 'problem'); assert.equal(bad.final.id, 'req_x');
});

test('sözleşme: /v1/ask, Bearer ASK anahtarı, prompt (messages yok), done', async () => {
  clearCache();
  const f = fakeFetch(() => sse([{ status: 'wait', elapsed: 30 }, doneEv('Merhaba\n```json\n{"actions":[{"type":"asset","id":"FX:USDTRY"}]}\n```')]));
  const r = await ask({ settings: SET, model: 'fleet', text: 'doları aç', context: { x: 1 }, fetchImpl: f });
  assert.equal(r.text, 'Merhaba'); assert.equal(r.actions[0].id, 'FX:USDTRY');
  const call = f.askCalls()[0];
  assert.ok(call.url.endsWith('/v1/ask'));
  assert.equal(call.opts.headers.Authorization, 'Bearer ask-anahtar');
  assert.equal(call.body.prompt, 'doları aç'); assert.equal(call.body.messages, undefined);
  assert.ok(call.body.system.includes('BAĞLAM'));
});

test('ö nbellek: aynı soru ikinci kez sunucuya gitmez', async () => {
  clearCache();
  const f = fakeFetch(() => sse([doneEv('Aynı.')]));
  const a = await ask({ settings: SET, model: 'fleet', text: 'aynı soru', fetchImpl: f });
  const b = await ask({ settings: SET, model: 'fleet', text: 'aynı soru', fetchImpl: f });
  assert.equal(f.askCalls().length, 1); assert.equal(b.fromCache, true); assert.equal(a.text, b.text);
});

test('problem: anında tekrar yok, id taşınıyor', async () => {
  clearCache();
  const f = fakeFetch(() => sse([{ status: 'wait', elapsed: 30 }, { status: 'problem', id: 'req_fail' }]));
  await assert.rejects(ask({ settings: SET, model: 'fleet', text: 'olmaz soru', fetchImpl: f }),
    (e) => e instanceof AIProblem && e.kind === 'problem' && e.requestId === 'req_fail');
  assert.equal(f.askCalls().length, 1);
});

test('HTTP hata tablosu: 401/400/413 tekrar denenmez, günlük limit, model_not_found->fleet', async () => {
  clearCache();
  const seq = (responses) => fakeFetch((n) => responses[Math.min(n - 1, responses.length - 1)]);
  await assert.rejects(ask({ settings: SET, model: 'fleet', text: 'a401', fetchImpl: seq([new Response(errBody('no'), { status: 401 })]) }),
    (e) => e.kind === 'auth');
  await assert.rejects(ask({ settings: SET, model: 'fleet', text: 'a413', fetchImpl: seq([new Response(errBody('big'), { status: 413 })]) }),
    (e) => e.kind === 'too_large');
  await assert.rejects(ask({ settings: SET, model: 'fleet', text: 'a429g', fetchImpl: seq([new Response(errBody('limit', 'ask_daily_limit_reached'), { status: 429 })]) }),
    (e) => e.kind === 'daily_limit');
  const f404 = seq([new Response(errBody('yok', 'model_not_found'), { status: 404 }), sse([doneEv('Filo.')])]);
  const r = await ask({ settings: SET, model: 'deep', text: 'model404 soru', fetchImpl: f404 });
  assert.equal(r.text, 'Filo.');
  assert.deepEqual(f404.askCalls().map((c) => c.body.model), ['deep', 'fleet']);
});

test('429 + Retry-After: bekleyip bir kez daha dener', async () => {
  clearCache();
  const f = fakeFetch((n) => (n === 1
    ? new Response(errBody('yavaş'), { status: 429, headers: { 'Retry-After': '0' } })
    : sse([doneEv('Oldu.')])) );
  const r = await ask({ settings: SET, model: 'fleet', text: 'retry soru', fetchImpl: f, sleepImpl: async () => {} });
  assert.equal(r.text, 'Oldu.'); assert.equal(f.askCalls().length, 2);
});

test('eşzamanlılık sınırı: aynı anda en çok 2 istek', async () => {
  clearCache();
  let activeNow = 0, maxActive = 0;
  const f = fakeFetch(() => {
    activeNow++; maxActive = Math.max(maxActive, activeNow);
    return new Response(new ReadableStream({
      start(c) { setTimeout(() => { activeNow--; c.enqueue(enc.encode(`data: ${JSON.stringify(doneEv('x'))}\n`)); c.close(); }, 60); },
    }), { status: 200 });
  });
  await Promise.all(['s1', 's2', 's3', 's4'].map((t) => ask({ settings: SET, model: 'fleet', text: t, fetchImpl: f })));
  assert.ok(maxActive <= 2, `maxActive=${maxActive}`);
});

test('limit yardımcıları', () => {
  const now = new Date('2026-12-23T10:00:00Z');
  assert.equal(dailyLimitWaitMs(now), 14 * 3600_000);
  assert.equal(parseRetryAfter('45'), 45);
  assert.ok(parseRetryAfter('Wed, 23 Dec 2026 10:00:30 GMT', now.getTime()) === 30);
  assert.equal(pickModel('grafiğe bak', 'auto', { hasImage: true }), 'vision');
});

test('canlı emtia/döviz mumları (CANLI=1)', { skip: !process.env.CANLI }, async () => {
  for (const id of ['FX:USDTRY', 'EMTIA:ONSALTIN', 'EMTIA:GUMUS', 'EMTIA:GRAMALTIN', 'FX:EURTRY']) {
    const b = await barsOf(id, 'D', 60);
    assert.ok(b.length > 10, id);
    b.forEach((x, i) => assert.ok(!i || x.time > b[i - 1].time, id));
    const q = await quoteAsset(id);
    assert.ok(q.price > 0, id);
    console.log(id, b.length, q.price.toFixed(2), q.change);
  }
  const [ons, fx, gram] = await Promise.all([quoteAsset('EMTIA:ONSALTIN'), quoteAsset('FX:USDTRY'), quoteAsset('EMTIA:GRAMALTIN')]);
  assert.ok(Math.abs(gram.price - (ons.price * fx.price) / 31.1034768) < 0.01);
});
