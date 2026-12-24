import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/analysis.js';
import { parse } from '../src/commands.js';
import { bucket, toBars, findSymbol, normTf } from '../src/yahoo.js';
import { split, baseUrl, pickModel, readReply } from '../src/ai.js';

const act = (t) => parse(t).actions.map((a) => [a.type, a.tool ?? a.ticker ?? a.tf ?? a.id, a.inputs?.length].filter(Boolean).join(':')).join(' ');
const ts = (s) => Date.parse(s + '+03:00');

test('Türkçe komutlar', () => {
  const cases = {
    'RSI ekle': 'indicator:rsi', 'rsi kaldır': 'remove_indicator:rsi', 'destek ve direnci çiz': 'draw:destek', 'Garan haftalık': 'symbol:GARAN timeframe:W',
    'thyao': 'symbol:THYAO', 'THYAO 4 saatlik trend çiz': 'symbol:THYAO timeframe:240 draw:trend', '50 günlük ortalama ekle': 'indicator:moving-average:50',
    'ema 20 ekle': 'indicator:moving-average:20', 'çizimleri sil': 'clear', 'fibonacci çiz': 'draw:fibonacci', 'FVG göster': 'draw:bosluk',
    'KANAL ÇİZ': 'draw:kanal', 'supertrend ekle': 'indicator:supertrend', 'desteği kaldır': 'erase:destek', 'ISCTR günlük': 'symbol:ISCTR timeframe:D', 'isctr': 'symbol:ISCTR',
    'RSI 30 altına inince işaret koyan indikatör yaz': '', '9 ve 21 EMA kesişince ok koyan indikatör yaz': '', 'üçgen formasyonu çiz': 'draw:formasyon', 'ikili tepe göster': 'draw:formasyon', 'GARAN bu hisseye özel çiz': 'symbol:GARAN',
    'giriş stop hedef göster': 'draw:plan', '15 dakikalık': 'timeframe:15', 'BIST 100 aç': 'symbol:XU100', 'merhaba nasılsın': '',
  };
  for (const [k, v] of Object.entries(cases)) assert.equal(act(k), v, k);
  assert.equal(parse('bu hisseyi yorumla').ask, true);
  assert.equal(parse('RSI ekle').ask, false);
});

test('mum dilimleri', () => {
  assert.equal(bucket(ts('2026-12-23T14:10:00'), 'D'), ts('2026-12-23T09:30:00'));
  assert.equal(bucket(ts('2026-12-23T14:10:00'), 'W'), ts('2026-12-21T09:30:00'));
  assert.equal(bucket(ts('2026-12-20T14:10:00'), 'W'), ts('2026-12-14T09:30:00'));
  assert.equal(bucket(ts('2026-12-23T14:10:00'), '240'), ts('2026-12-23T13:30:00'));
  assert.equal(bucket(ts('2026-12-23T14:10:00'), 'M'), ts('2026-12-01T09:30:00'));
  assert.equal(normTf('1D'), 'D'); assert.equal(normTf('3'), null);
});

test('Yahoo yanıtı: boş satır atılır, son satır mevcut muma eklenir', () => {
  const s = (x) => ts(x) / 1000;
  const j = { chart: { result: [{ timestamp: [s('2026-12-21T00:00:00'), s('2026-12-22T00:00:00'), s('2026-12-23T14:00:00')], indicators: { quote: [{ open: [10, null, 11], high: [12, null, 13], low: [9, null, 10], close: [11, null, 12.5], volume: [100, null, 40] }] } }] } };
  const b = toBars(j, 'W');
  assert.equal(b.length, 1);
  assert.deepEqual([b[0].open, b[0].high, b[0].low, b[0].close, b[0].volume], [10, 13, 9, 12.5, 140]);
  assert.deepEqual(toBars({ chart: { result: null } }, 'D'), []);
});

test('yapay zekâ yanıtı ayrılır', () => {
  const r = split('Görünüm güçlü.\n```json\n{"actions":[{"type":"draw","tool":"destek"}]}\n```');
  assert.deepEqual([r.text, r.actions.length, r.pine], ['Görünüm güçlü.', 1, null]);
  assert.equal(split('<think>x</think>Tamam').text, 'Tamam');
  assert.match(split('Kod:\n```pine\n//@version=5\nindicator("a")\n```').pine, /^\/\/@version=5/);
  assert.equal(split('Bak {"actions":[{"type":"clear"}]}').actions[0].type, 'clear');
  assert.equal(split('```json\nbozuk\n```').actions.length, 0);
  assert.equal(baseUrl(' x.onrender.com/v1/ '), 'https://x.onrender.com');
  assert.deepEqual(['RSI nedir?', 'THYAO yorumla', 'bir EMA indikatörü yaz', 'son haberler'].map((t) => pickModel(t)), ['fast', 'deep', 'code', 'web']);
});

test('bekletme satırları yanıta karışmaz', () => {
  const full = { choices: [{ message: { content: 'Wait and see: bekle ve gör.' } }] }, j = JSON.stringify(full), want = 'Wait and see: bekle ve gör.';
  const d = (c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`;
  for (const [k, body] of Object.entries({
    nesne: full, satir: `wait\nwait\n${j}`, bitisik: `wait wait wait${j}`, tirnak: `"wait"\n"wait"\n${j}`, durum: `{"status":"wait"}\n{"status":"wait"}\n${j}`,
    sse: `data: wait\n\n: wait\n\ndata: ${j}\n\ndata: [DONE]\n\n`, parca: d('wait') + d('wait') + d('Wait and see: ') + d('bekle ve gör.'), duz: `wait\nwait\n${want}`,
  })) assert.equal(readReply(body).text, want, k);
  assert.equal(readReply('wait\nwait\n').text, '');
  assert.equal(readReply({ choices: [{ message: { content: 'wait' } }] }).text, '');
  assert.match(readReply('wait\n{"error":{"message":"kota"}}').error, /kota/);
});

const wave = (n = 300) => Array.from({ length: n }, (_, i) => {
  const c = 100 + i * 0.1 + 8 * Math.sin(i / 9), o = 100 + (i - 1) * 0.1 + 8 * Math.sin((i - 1) / 9);
  return { time: i * 864e5, open: o, close: c, high: Math.max(o, c) + 0.6, low: Math.min(o, c) - 0.6, volume: 1000 };
});
test('seviyeler tutarlı', () => {
  const b = wave(), c = b.at(-1).close;
  for (const z of A.supportResistance(b)) { assert.ok(z.low < z.high); assert.ok(z.side === 'support' ? z.low <= c : z.high >= c); }
  const p = A.tradePlan(b);
  if (p.ok) assert.ok(p.stop < p.entry && p.entry < p.target);
  const t = A.trendLines(b);
  for (const l of [t.support, t.resistance]) if (l) assert.ok(l.p.time < l.q.time);
  assert.equal(A.rsi(Array.from({ length: 40 }, (_, i) => i + 1)).at?.(-1) ?? 100, 100);
  JSON.stringify(A.facts(b));
  const an = A.anchors(b), real = new Set(b.flatMap((x) => [`${x.time}|${x.high}`, `${x.time}|${x.low}`, `${x.time}|${x.close}`]));
  assert.ok(an.length > 5 && an.length <= 27 && an.every((x) => real.has(`${x.time}|${x.price}`)));
  for (const n of [1, 5, 21]) A.facts(b.slice(0, n));
});

test('formasyonlar', () => {
  // Köşeleri verilen fiyat yolundan mum üretir.
  const make = (pts) => { const v = []; pts.slice(1).forEach((p, k) => { for (let i = 0; i < 10; i++) v.push(pts[k] + ((p - pts[k]) * i) / 10); }); v.push(pts.at(-1)); return v.map((c, i) => ({ time: i * 864e5, open: c, close: c, high: c + 0.5, low: c - 0.5, volume: 1 })); };
  const names = (...p) => A.patterns(make(p)).map((x) => x.name);
  assert.deepEqual(names(80, 100, 90, 110, 90, 100, 94), ['Omuz baş omuz']);
  assert.ok(names(80, 110, 95, 110, 100).includes('İkili tepe'));
  assert.ok(names(120, 90, 105, 90, 101).includes('İkili dip'));
  assert.ok(names(100, 120, 92, 116, 96, 112, 100, 106).includes('Simetrik üçgen'));
  assert.deepEqual(names(50, 60, 70, 80, 90, 100), []);
});

test('gerçek BIST verisi', { skip: !process.env.CANLI }, async () => {
  for (const s of ['THYAO', 'ASELS', 'GARAN', 'XU100', 'SASA', 'A1YEN']) for (const [i, d, tf] of [['1d', 800, 'D'], ['60m', 150, '60'], ['1wk', 1800, 'W']]) {
    const now = Date.now() / 1000 | 0;
    const j = await (await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${s}.IS?interval=${i}&period1=${now - d * 86400}&period2=${now}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })).json();
    const b = A.cleanTail(toBars(j, tf)).bars, c = b.at(-1).close, z = A.supportResistance(b), p = A.tradePlan(b);
    assert.ok(b.length > 20, s); b.forEach((x, k) => assert.ok(!k || x.time > b[k - 1].time));
    for (const q of z) assert.ok(q.side === 'support' ? q.low <= c : q.high >= c, `${s} ${tf}`);
    if (p.ok) assert.ok(p.stop < p.entry && p.entry < p.target);
    console.log(s, tf, b.length, c, z.map((q) => `${q.side[0]}${q.low}-${q.high}(${q.touches})`).join(' '), A.patterns(b).map((x) => x.name).join('+'), p.ok ? `rr${p.rr.toFixed(1)}` : p.reason);
  }
});
assert.ok(findSymbol('THYAO'));
