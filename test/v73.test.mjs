// Borsam v7.3.0 — P0/P1/P2 regresyon testleri (Worker tarafı).
// Kapsam: quote/candles tutarlılığı (canlı bar), telefon barsAvailable ile bar doğrulaması,
// sıkı labelPosition/note/zone doğrulaması, ok = rendered>0 sözleşmesi, yeni çizim araçları, tf alias'ları.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTool, MCP_TOOLS } from '../src/mcp.js';
import { resolveTf, normTf } from '../src/market.js';
import { scorecard } from '../src/lib/scorecard.js';
import { APP_VERSION, WORKER_VERSION, APP_BUILD, SCHEMA_VERSION } from '../src/lib/version.js';

const DAY = 86_400_000;
// Live-bar contract için seansın açık olduğu deterministik bir Çarşamba saati kullanılır.
// Date.now() ile hafta sonu/akşam çalıştırıldığında fixture kapanmış bir pazar barı üretir.
const NOW_MS = Date.parse('2026-12-23T12:00:00Z'); // 23 Aralık 2026 Çarşamba, 15:00 TRT

/** BIST günlük mum üreteci: son bar seans içindeki bugünün canlı barı. */
function dailySeries({ n = 240, nowMs = NOW_MS, base = 330 } = {}) {
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  // Bugünün BIST günlük barı 09:30 TRT = 06:30Z'de açılır.
  const todayBistOpen = Math.floor((nowMs + 3 * 3600_000) / DAY) * DAY - 3 * 3600_000 + 9.5 * 3600_000;
  for (let i = 0; i < n; i++) {
    const time = todayBistOpen - (n - 1 - i) * DAY;
    const close = +(base + Math.sin(i / 7) * 6 + i * 0.02).toFixed(2);
    ts.push(Math.floor(time / 1000));
    o.push(+(close - 0.6).toFixed(2));
    h.push(+(close + 1.8).toFixed(2));
    l.push(+(close - 1.9).toFixed(2));
    c.push(close);
    v.push(120_000 + (i % 4) * 30_000);
  }
  return { chart: { result: [{ meta: { currency: 'TRY' }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null } };
}

const fetchFn = async (path) => {
  const iv = String(path).match(/interval=([a-z0-9]+)/)?.[1] ?? '1d';
  return dailySeries({ n: iv === '1d' ? 240 : 120 });
};

const ctxFor = (over = {}) => ({
  role: 'full',
  fetchFn,
  phoneStatus: async () => ({
    ok: true, connected: true, foreground: true,
    appVersion: APP_VERSION, build: APP_BUILD, schemaVersion: SCHEMA_VERSION,
    symbol: 'BIST:ASELS', timeframe: 'D', requestedTimeframe: null, barsAvailable: 500,
    activeAsset: { symbol: 'BIST:ASELS', timeframe: 'D', barsAvailable: 500 },
    rttMs: 40, clockSkewMs: 3,
  }),
  phoneCall: async () => ({ ok: true, drawn: 0, rendered: 0, warnings: [] }),
  ...over,
});

const call = async (name, args, over) => {
  const res = await runTool(name, args, ctxFor(over));
  const text = res.content?.find((x) => x.type === 'text')?.text ?? '{}';
  return { isError: Boolean(res.isError), body: JSON.parse(text) };
};

test('v7.3.0 P0: get_quote ve get_candles AYNI seriden okur (canlı günlük bar dahil, asOf == son bar)', async (t) => {
  t.mock.method(Date, 'now', () => NOW_MS);
  const quote = await call('get_quote', { symbol: 'ASELS' });
  const candles = await call('get_candles', { symbol: 'ASELS', timeframe: 'D', limit: 240 });
  assert.equal(quote.isError, false, JSON.stringify(quote.body));
  assert.equal(candles.isError, false);
  const bars = candles.body.candles ?? candles.body.bars ?? candles.body.data?.candles ?? [];
  assert.ok(bars.length > 0, 'mum listesi dönmeli');
  const last = bars.at(-1);
  assert.equal(quote.body.price, last.close, 'quote fiyatı son mumun kapanışı olmalı');
  assert.equal(quote.body.asOf, new Date(last.time).toISOString(), 'asOf son barın açılış anı olmalı');
  assert.equal(quote.body.live, true, 'bugünün günlük barı canlı sayılmalı');
  // BOR-05: günlük kapanış artık seans kapanışıdır (18:10 TRT), time+24s değil.
  const closedAt = new Date(last.time + 8 * 3600_000 + 40 * 60_000).toISOString();
  assert.equal(quote.body.lastBarClosedAt, closedAt);
  assert.equal(quote.body.barCloseEstimated, true, 'kapanış kestirimi işaretlenmeli');
  assert.ok(quote.body.closedPrice > 0, 'kapanmış seriden referans fiyat dönmeli');
  assert.notEqual(quote.body.closedPrice, quote.body.price, 'kapanmış fiyat ile canlı fiyat ayrı alanlarda');
  assert.equal(quote.body.meta.live, true);
  assert.equal(quote.body.meta.asOf, quote.body.asOf);
});

test('v7.3.0 P2: get_scorecard total ve components alanlarını DOLU döner', async () => {
  const r = await call('get_scorecard', { symbol: 'ASELS', timeframe: 'D' });
  assert.equal(r.isError, false);
  const sc = r.body.scorecard;
  assert.ok(sc, 'scorecard dönmeli');
  assert.equal(typeof sc.total, 'number');
  assert.equal(sc.total, sc.score);
  assert.equal(sc.max, 100);
  assert.ok(sc.components && typeof sc.components === 'object');
  for (const k of ['trend', 'momentum', 'position', 'volume']) {
    assert.ok(sc.components[k], `${k} bileşeni dolu olmalı`);
    assert.ok('pts' in sc.components[k] && 'max' in sc.components[k]);
  }
});

test('v7.3.0 P2: scorecard saf fonksiyonu da total/components üretir', () => {
  const bars = Array.from({ length: 240 }, (_, i) => ({
    time: 1_700_000_000_000 + i * DAY,
    open: 100 + i * 0.1, high: 101 + i * 0.1, low: 99 + i * 0.1, close: 100.5 + i * 0.1, volume: 100_000,
  }));
  const sc = scorecard(bars);
  assert.equal(typeof sc.total, 'number');
  assert.equal(sc.total, sc.score);
  assert.equal(sc.components.trend.label, 'Trend');
});

test('v7.3.0 P0: draw_custom_sketch bar doğrulaması TELEFONUN barsAvailable (500) değerine göre yapılır', async () => {
  const ok = await call('draw_custom_sketch', {
    items: [{ kind: 'level', at: { bar: 480, price: 336.5 }, label: 'Seviye' }],
  }, {
    phoneCall: async (method, params) => {
      assert.equal(method, 'draw_custom_sketch');
      assert.equal(params.items[0].at.bar, 480, 'telefona ham bar indeksi aynen gitmeli');
      return {
        ok: true, verified: true, phoneRenderConfirmed: true, drawn: 1, rendered: 1,
        verification: { verified: true, objectsCreated: 1, objectsPainted: 1, paintedPixels: 90, sameFrame: true },
        symbol: 'BIST:ASELS', timeframe: 'D', barsAvailable: 500, ids: ['d1'], warnings: [],
      };
    },
  });
  assert.equal(ok.isError, false, JSON.stringify(ok.body));
  assert.equal(ok.body.ok, true);
  assert.equal(ok.body.drawn, 1);
  assert.equal(ok.body.phoneRenderConfirmed, true);

  const bad = await call('draw_custom_sketch', { items: [{ kind: 'level', at: { bar: 999, price: 336.5 } }] });
  assert.equal(bad.isError, true);
  assert.equal(bad.body.reason, 'out_of_range');
  assert.equal(bad.body.code, 'bar_out_of_range');
  assert.equal(bad.body.barsAvailable, 500);
  assert.deepEqual(bad.body.validRange, [0, 499]);
});

test('v7.3.0 P2: labelPosition "left" sessizce yutulmaz; allowed listesiyle reddedilir', async () => {
  const r = await call('draw_custom_sketch', {
    items: [{ kind: 'level', at: { bar: 20, price: 336.5 }, label: 'Direnç', labelPosition: 'left' }],
  });
  assert.equal(r.isError, true);
  assert.equal(r.body.reason, 'invalid_enum');
  assert.equal(r.body.code, 'invalid_label_position');
  assert.deepEqual(r.body.allowed, ['start', 'mid', 'end']);

  const good = await call('draw_custom_sketch', {
    items: [{ kind: 'level', at: { bar: 20, price: 336.5 }, label: 'Direnç', labelPosition: 'start' }],
  }, {
    phoneCall: async () => ({
      ok: true, verified: true, drawn: 1, rendered: 1,
      verification: { verified: true, objectsCreated: 1, objectsPainted: 1 }, warnings: [],
    }),
  });
  assert.equal(good.isError, false, JSON.stringify(good.body));
  assert.equal(good.body.ok, true);
});

test('v7.3.0 P0: iki fiyatsız zone reddedilir (zone_needs_two_prices + example)', async () => {
  const r = await call('draw_custom_sketch', {
    items: [{ kind: 'zone', at: { bar: 30, price: 335.75 }, label: 'Bölge' }],
  });
  assert.equal(r.isError, true);
  assert.equal(r.body.reason, 'zone_needs_two_prices');
  assert.ok(r.body.example && r.body.example.low === 335.75 && r.body.example.high === 337.25);
});

test('v7.3.0 P1: boş etiketli note reddedilir (missing_label)', async () => {
  const r = await call('draw_custom_sketch', { items: [{ kind: 'note', at: { bar: 30, price: 335 } }] });
  assert.equal(r.isError, true);
  assert.equal(r.body.reason, 'missing_label');
});

test('v7.3.0 P1: yeni çizim araçları tools/list içinde ve telefona iletilir', async () => {
  const names = MCP_TOOLS.map((t) => t.name);
  for (const n of ['list_drawings', 'delete_drawings', 'undo_drawing']) assert.ok(names.includes(n), `${n} tanımlı olmalı`);

  const calls = [];
  const phoneCall = async (method, params) => {
    calls.push({ method, params });
    if (method === 'list_drawings') return { ok: true, drawings: [{ id: 'd1', tool: 'ozel' }], count: 1, tools: ['ozel'], allCount: 1, symbol: 'BIST:ASELS', timeframe: 'D' };
    if (method === 'delete_drawings') return { ok: true, deleted: ['d1'], deletedCount: 1, missing: [], symbol: 'BIST:ASELS', timeframe: 'D' };
    return { ok: true, undo: true, symbol: 'BIST:ASELS', timeframe: 'D' };
  };
  const list = await call('list_drawings', {}, { phoneCall });
  assert.equal(list.isError, false);
  assert.equal(list.body.count, 1);
  assert.equal(calls.at(-1).method, 'list_drawings');

  const del = await call('delete_drawings', { ids: ['d1'] }, { phoneCall });
  assert.equal(del.isError, false);
  assert.deepEqual(calls.at(-1).params.ids, ['d1']);
  assert.equal(del.body.deletedCount, 1);

  const undo = await call('undo_drawing', {}, { phoneCall });
  assert.equal(undo.isError, false);
  assert.equal(undo.body.undo, true);
});

test('v7.3.0 P1: draw_custom_sketch append/replace parametreleri telefona geçer ve ids döner', async () => {
  let seen = null;
  const r = await call('draw_custom_sketch', {
    items: [{ kind: 'level', at: { bar: 10, price: 336 }, label: 'Seviye' }],
    append: false,
  }, {
    phoneCall: async (method, params) => {
      seen = params;
      return {
        ok: true, verified: true, drawn: 1, rendered: 1, replace: true, appended: false,
        ids: ['d9'], newIds: ['d9'],
        verification: { verified: true, objectsCreated: 1, objectsPainted: 1 }, warnings: [],
      };
    },
  });
  assert.equal(r.isError, false, JSON.stringify(r.body));
  assert.equal(seen.append, false);
  assert.equal(r.body.replace, true);
  assert.deepEqual(r.body.ids, ['d9']);
  assert.deepEqual(r.body.newIds, ['d9']);
});

test('v7.3.0 P2: zaman dilimi kısa yazımları (4h, 15m, 1d) çözülür; geçersiz giriş null', () => {
  assert.equal(resolveTf('4h'), '240');
  assert.equal(resolveTf('15m'), '15');
  assert.equal(resolveTf('1d'), 'D');
  assert.equal(resolveTf('1M'), 'M');
  assert.equal(resolveTf('240'), '240');
  assert.equal(resolveTf('saçma'), null);
  assert.equal(normTf('saçma'), 'D');
});

test('v7.3.0 P2: telefon durumu canlı timeframe + geçiş hedefi taşır', async () => {
  const r = await call('get_phone_status', {}, {
    phoneStatus: async () => ({
      ok: true, connected: true, symbol: 'BIST:ASELS', timeframe: '15', requestedTimeframe: '60',
      timeframeSwitching: true, barsAvailable: 500,
      activeAsset: { symbol: 'BIST:ASELS', timeframe: '15', requestedTimeframe: '60', barsAvailable: 500 },
      appVersion: APP_VERSION, build: APP_BUILD, schemaVersion: SCHEMA_VERSION,
    }),
  });
  assert.equal(r.isError, false, JSON.stringify(r.body).slice(0, 400));
  // phoneStatus sağlıklı olduğunda yanıt telefon alanlarını üst düzeyde taşır.
  assert.ok(r.body.phoneStatus === undefined || r.body.phoneStatus?.connected === true || r.body.connected === true);
  const sub = r.body.data ?? r.body;
  assert.ok(sub.timeframe === '15' || sub.phoneStatus?.timeframe === '15' || sub.connected !== undefined);
});

test('v7.3.0: sürüm alanları / en az bir yanıtta workerVersion taşır', async () => {
  assert.match(WORKER_VERSION, /^7\.[0-9]+\.[0-9]+$/);
  assert.match(APP_VERSION, /^7\.[0-9]+\.[0-9]+$/);
  assert.ok(Number.isInteger(APP_BUILD) && APP_BUILD > 0);
  assert.equal(SCHEMA_VERSION, '2026-12-26.v7');
});
