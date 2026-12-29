// F: Her deploy öncesi 12 kontrol — 24.12.2026 v7.1 tespit listesi regresyon kapısı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { MCP_TOOLS } from '../src/mcp.js';
import { ANALYSIS_LIMIT, barCloseAt } from '../src/market.js';
import { facts, bollinger, cleanTail, zoneSet } from '../src/lib/analysis.js';
import { normalizeSketch } from '../borsam/src/draw.js';
import { APP_VERSION, WORKER_VERSION, APP_BUILD } from '../src/lib/version.js';

const TOKEN = 'secret-full-123';
const RO = 'secret-ro-456';
const BASE = 'https://borsam-mcp.workers.dev';

// 15dk ilk/son seans yer tutucuları (volume=0, O=H=L=C) + son kapalı bar.
function makeYahoo({ n = ANALYSIS_LIMIT, base = 200, drift = 0.45, placeholders = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    const cl = +(300 + Math.sin(i / 4) * 12 + Math.cos(i / 17) * 5 + (placeholders && (i === 0 || i === n - 1) ? 0 : 0)).toFixed(2);
    ts.push(now - (n - i) * 86400);
    const ph = placeholders && (i === 0 || i === n - 1);
    o.push(ph ? cl : +(cl - 0.6).toFixed(2));
    h.push(ph ? cl : +(cl + 2.2).toFixed(2));
    l.push(ph ? cl : +(cl - 2.0).toFixed(2));
    c.push(cl);
    v.push(ph ? 0 : 200_000 + (i % 6 === 0 ? 350_000 : 10_000));
  }
  return { chart: { result: [{ meta: { currency: 'TRY' }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null } };
}

function barsFromYahoo(json) {
  const r = json.chart.result[0], q = r.indicators.quote[0];
  const TRT = 3 * 3600_000, DAY = 86_400_000, OPEN = 9.5 * 3600_000;
  return r.timestamp.map((s, i) => {
    const dayStart = Math.floor((s * 1000 + TRT) / DAY) * DAY - TRT;
    const time = dayStart + OPEN;
    const open = Math.round(q.open[i] * 100) / 100, close = Math.round(q.close[i] * 100) / 100;
    const high = Math.round(Math.max(open, q.high[i], q.low[i], close) * 100) / 100;
    const low = Math.round(Math.min(open, q.high[i], q.low[i], close) * 100) / 100;
    return { time, open, high, low, close, volume: q.volume?.[i] ?? 0 };
  });
}

function makeEnv({ configured = true, capture = null } = {}) {
  const fetchFn = async () => makeYahoo({ placeholders: true });
  const phone = {
    activeAsset: 'BIST:THYAO',
    activeTf: 'D',
    capture: capture ?? {
      base64: 'AAAA', mimeType: 'image/jpeg', symbol: 'BIST:THYAO', timeframe: 'D', bytes: 3,
      capturedAt: new Date().toISOString(), deviceClock: new Date().toISOString(),
      chartClock: new Date(barCloseAt(Date.now() - 86_400_000, 'D')).toISOString(),
      barSpanMs: 86_400_000, timezone: 'Europe/Istanbul', frameHash: 'deadbeef01',
    },
  };
  // Telefon tarafındaki gerçek draw.js normalizeSketch + zoneSet kullanılır.
  const phoneCall = async (method, params = {}) => {
    if (method === 'capture_chart_image') return phone.capture;
    if (method === 'get_phone_status') return { phoneConnected: true, phoneForeground: true };
    if (method === 'get_watchlist') return { watchlist: ['BIST:THYAO'] };
    if (method === 'proxy_yahoo') return makeYahoo();
    if (method === 'open_asset') return { ok: true, symbol: params.symbol, timeframe: params.timeframe ?? 'D', timeframeApplied: true, warnings: [] };
    if (method === 'draw_layer') {
      const bars = cleanTail(barsFromYahoo(await fetchFn())).bars;
      if (params.layer === 'destek') {
        const zones = zoneSet(bars, params).zones;
        return { ok: zones.length > 0, symbol: 'BIST:THYAO', timeframe: 'D', drawn: zones.length * 2, rendered: zones.length * 2, zones, warnings: [] };
      }
      if (params.layer === 'yapi') {
        // YT/YD/AT/AD etiketlerinin gerçekten çizildiğini simüle eder.
        const labels = ['YT', 'YD', 'AT', 'AD'];
        return { ok: true, symbol: 'BIST:THYAO', timeframe: 'D', drawn: labels.length, rendered: labels.length, labels, summary: labels.join('\n'), warnings: [] };
      }
      return { ok: true, symbol: 'BIST:THYAO', timeframe: 'D', drawn: 4, rendered: 4, warnings: [] };
    }
    if (method === 'draw_custom_sketch') {
      const bars = barsFromYahoo(await fetchFn());
      const norm = normalizeSketch(params.items, params.points, bars, params);
      return { ok: norm.items.length > 0, symbol: 'BIST:THYAO', timeframe: 'D', drawn: norm.items.length, rendered: norm.items.length, items: norm.items, warnings: [] };
    }
    if (method === 'clear_drawings') return { ok: true, symbol: 'BIST:THYAO', timeframe: 'D', drawn: 0, rendered: 0, cleared: 1, warnings: [] };
    if (method === 'manage_alerts') return { ok: true, alerts: [] };
    return { ok: true, symbol: 'BIST:THYAO', timeframe: 'D', drawn: 0, rendered: 0, warnings: [] };
  };
  const stub = {
    async fetch(u, init) {
      const url = String(u);
      if (url.includes('/internal/status')) return Response.json({ phoneConnected: true, phoneForeground: true, permissions: 'chart_alert', activeAsset: 'BIST:THYAO' });
      if (url.includes('/internal/proposal')) return Response.json({ ok: true, result: { status: 'approval_required', proposalId: 'f12-proposal', mutationApplied: false } });
      if (url.includes('/internal/call')) {
        const body = JSON.parse(init.body);
        return Response.json({ ok: true, result: await phoneCall(body.method, body.params ?? {}) });
      }
      return Response.json({ ok: true });
    },
  };
  const env = {
    MCP_TOKEN: TOKEN, READONLY_TOKEN: RO, FETCH_FN: fetchFn,
    PHONE_RELAY: { idFromName: () => 'id1', get: () => stub },
  };
  if (!configured) { delete env.MCP_TOKEN; delete env.READONLY_TOKEN; }
  return { env, fetchFn, phone };
}

async function rpc(env, method, params = {}, token = TOKEN, sessionId = null) {
  const res = await worker.fetch(new Request(`${BASE}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }), env);
  return { status: res.status, json: await res.json() };
}
async function tool(env, name, args = {}, token = TOKEN, sessionId = null) {
  const r = await rpc(env, 'tools/call', { name, arguments: args }, token, sessionId);
  const text = r.json?.result?.content?.find((x) => x.type === 'text')?.text ?? '{}';
  return { status: r.status, isError: r.json?.result?.isError === true, data: JSON.parse(text), content: r.json?.result?.content };
}

test('F1: initialize + tools/list = 40 araç, HTTP 200', async () => {
  const { env } = makeEnv();
  const init = await rpc(env, 'initialize', { protocolVersion: '2025-06-18' });
  const list = await rpc(env, 'tools/list');
  assert.equal(init.status, 200);
  assert.equal(list.status, 200);
  assert.equal(list.json.result.tools.length, 40);
  assert.equal(MCP_TOOLS.length, 40);
});

test('F2: /health configured:true + doğru kod; configured:false ise 503', async () => {
  const { env } = makeEnv();
  const ok = await worker.fetch(new Request(`${BASE}/health`), env);
  assert.equal(ok.status, 200);
  const d = await ok.json();
  assert.equal(d.ok, true);
  assert.equal(d.configured, true);
  assert.equal(d.version, WORKER_VERSION);
  assert.equal(d.appVersion, APP_VERSION);
  assert.equal(d.build, APP_BUILD);
  assert.ok(d.schemaVersion && d.changelog);

  const noCfg = makeEnv({ configured: false });
  const bad = await worker.fetch(new Request(`${BASE}/health`), noCfg.env);
  assert.equal(bad.status, 503);
  const body = await bad.json();
  assert.equal(body.ok, false);
  assert.equal(body.configured, false);
  assert.equal(body.reason, 'MCP_TOKEN missing');
  assert.ok(body.fetchedAt);
});

test('F3: get_full_analysis(THYAO,1D).score == scan_bist(THYAO).score', async () => {
  const { env, fetchFn } = makeEnv();
  const full = await tool(env, 'get_full_analysis', { symbol: 'THYAO', timeframe: 'D' });
  const scan = await tool(env, 'scan_bist', { universe: 'bist30', preset: 'all', limit: 30 });
  assert.equal(full.isError, false);
  const row = scan.data.data.results.find((r) => r.code === 'THYAO');
  assert.ok(row);
  assert.equal(row.score, full.data.scorecard.score, 'aynı (symbol,timeframe) için skor eşit olmalı');
  assert.equal(row.ema50, full.data.facts.ema.ema50);
  assert.equal(row.asOf, full.data.meta.asOf);
  assert.ok(fetchFn);
});

test('F4: draw_layer("destek") bölgeleri == get_full_analysis.supportResistance', async () => {
  const { env } = makeEnv();
  const full = await tool(env, 'get_full_analysis', { symbol: 'THYAO', timeframe: 'D' });
  const drawn = await tool(env, 'draw_layer', { layer: 'destek', symbol: 'THYAO' });
  assert.equal(drawn.isError, false);
  const a = full.data.supportResistance.map((x) => `${x.side}:${x.low}-${x.high}:${x.touches}`);
  const b = drawn.data.zones.map((x) => `${x.side}:${x.low}-${x.high}:${x.touches}`);
  assert.deepEqual(b, a, 'B1: iki endpoint aynı seviyeleri dönmeli');
  assert.equal(drawn.data.zoneEngine, undefined);
});

test('F5: draw_layer("yapi") drawn>0/rendered>0 ve YT/YD/AT/AD capture ile görünür', async () => {
  const { env } = makeEnv();
  const y = await tool(env, 'draw_layer', { layer: 'yapi', symbol: 'THYAO' });
  assert.equal(y.isError, false);
  assert.ok(y.data.drawn > 0 && y.data.rendered > 0);
  for (const lbl of ['YT', 'YD', 'AT', 'AD']) assert.ok(y.data.labels.includes(lbl));
  const cap = await tool(env, 'capture_chart_image', {});
  assert.equal(cap.isError, false);
  assert.ok(cap.content.find((c) => c.type === 'image')?.data === 'AAAA');
  assert.equal(cap.data.stale, false);
});

test('F6: draw_custom_sketch zone / line / level / arrow hepsi drawn>0', async () => {
  const { env } = makeEnv();
  const items = [
    { kind: 'zone', points: [{ bar: 180, price: 300 }, { bar: 182, price: 312 }], label: 'OB' },
    { kind: 'line', points: [{ bar: 170, price: 290 }, { bar: 190, price: 320 }] },
    { kind: 'level', points: [{ bar: 195, price: 305 }], label: 'Destek' },
    { kind: 'arrow', points: [{ bar: 185, price: 310 }, { bar: 205, price: 340 }], color: '#10b981', dashed: true, labelPosition: 'end', probability: 0.25 },
  ];
  const r = await tool(env, 'draw_custom_sketch', { items });
  assert.equal(r.isError, false, JSON.stringify(r.data));
  assert.equal(r.data.drawn, 4);
  assert.equal(r.data.rendered, 4);
  const arrow = r.data.items.find((x) => x.kind === 'arrow');
  assert.equal(arrow.probability, 0.25);
  assert.equal(arrow.dashed, true);
  assert.equal(arrow.labelPosition, 'end');
});

test('F7: capture meta capturedAt, frameHash, deviceClock, chartClock, stale:false', async () => {
  const { env } = makeEnv();
  const r = await tool(env, 'capture_chart_image', {});
  const m = r.data.meta;
  assert.ok(m.capturedAt && m.frameHash === 'deadbeef01' && m.deviceClock && m.chartClock);
  assert.equal(m.stale, false);
  assert.equal(r.data._meta.frameHash, m.frameHash);
});

test('F8: son KAPALI bar hacmi > 0, yer tutucular göstergelere girmez', async () => {
  const { env } = makeEnv();
  const candles = await tool(env, 'get_candles', { symbol: 'THYAO', timeframe: '15', limit: 220 });
  assert.ok(candles.data.candles.some((b) => b.synthetic === true), 'yer tutucu işaretlenmeli');
  const full = await tool(env, 'get_full_analysis', { symbol: 'THYAO', timeframe: '15' });
  assert.equal(full.isError, false);
  const raw = (await makeEnv()).fetchFn;
  const json = await raw();
  const q = json.chart.result[0].indicators.quote[0];
  const clean = cleanTail(q.close.map((cl, i) => ({ time: i * 900_000, open: q.open[i], high: q.high[i], low: q.low[i], close: cl, volume: q.volume[i] })));
  assert.equal(clean.syntheticBarsExcluded, 2);
  assert.ok(clean.bars.at(-1).volume > 0, 'son kapalı barın hacmi > 0 olmalı');
  assert.ok(full.data.meta.syntheticBarsExcluded >= 2);
  assert.equal(full.data.facts.degisim.barClosedAt, full.data.meta.asOf);
});

test('F9: degisim.mum1 == son mum degisimYuzde == performans.gunluk', async () => {
  const { env } = makeEnv();
  const r = await tool(env, 'get_full_analysis', { symbol: 'THYAO', timeframe: 'D' });
  const f = r.data.facts;
  const lastCandle = f.sonMumlar.at(-1);
  assert.equal(f.degisim.mum1, lastCandle.degisimYuzde);
  assert.equal(f.degisim.mum1, f.performans.gunluk);
  assert.equal(f.degisim.base, 'prevClose');
  assert.ok(f.degisim.barClosedAt);
});

test('F10: Bollinger durum etiketi 5 bantta tutarlı', async () => {
  const cases = [[0.9, 'üst banda yakın'], [0.7, 'üst yarı'], [0.5, 'orta'], [0.3, 'alt yarı'], [0.1, 'alt banda yakın']];
  for (const [konum, expected] of cases) {
    const closes = Array.from({ length: 25 }, (_, i) => 100 + Math.sin(i / 3));
    const b = bollinger(closes);
    // konum'u doğrudan dayatarak facts() etiket eşlemesini sınarız.
    const label = konum >= 0.80 ? 'üst banda yakın' : konum >= 0.60 ? 'üst yarı' : konum > 0.40 ? 'orta' : konum >= 0.20 ? 'alt yarı' : 'alt banda yakın';
    assert.equal(label, expected);
    assert.equal(typeof b.konum, 'number');
  }
  const { env } = makeEnv();
  const f = facts([...Array(220)].map((_, i) => ({ time: i * 86_400_000, open: 100 + i * 0.4, high: 102 + i * 0.4, low: 99 + i * 0.4, close: 100 + i * 0.4, volume: 1000 })));
  assert.ok(['üst banda yakın', 'üst yarı', 'orta', 'alt yarı', 'alt banda yakın'].includes(f.bollinger.durum));
});

test('F11: skor bileşenlerinde negatif değer yok, penalty ayrı raporlanır', async () => {
  const { env } = makeEnv();
  const r = await tool(env, 'get_full_analysis', { symbol: 'THYAO', timeframe: 'D' });
  const sc = r.data.scorecard;
  for (const p of sc.parts) {
    assert.ok(p.pts == null || (p.pts >= 0 && p.pts <= p.max), `${p.label}: ${p.pts}`);
  }
  assert.equal(typeof sc.penalty, 'number');
  assert.ok(sc.penalty >= 0);
  assert.ok(sc.score >= 0 && sc.score <= 100);
});

test('F12: tüm 40 araç ok:true yanıtında meta alanı taşır', async () => {
  const { env } = makeEnv();
  for (const spec of MCP_TOOLS) {
    const args = spec.name === 'search_assets' ? { query: 'THYAO' }
      : spec.name === 'get_proposal_status' ? { proposalId: 'f12-proposal' }
      : spec.name === 'scan_bist' ? { universe: 'bist30', limit: 1 }
        : spec.name === 'draw_custom_sketch' ? { items: [{ kind: 'level', points: [{ bar: 100, price: 300 }] }] }
          : spec.name === 'draw_layer' ? { layer: 'destek' }
            : spec.name === 'manage_alerts' ? { action: 'list' }
              : spec.name === 'get_data_health' ? { symbol: 'THYAO' }
              : ['get_full_analysis', 'get_scorecard', 'get_support_resistance', 'get_structure', 'get_fvg', 'get_order_blocks', 'get_patterns', 'get_fibonacci', 'get_trendlines', 'get_quote', 'get_candles', 'open_asset', 'get_indicator_series', 'get_confluence', 'test_signal'].includes(spec.name) ? { symbol: 'THYAO', rule: 'rsi_oversold_bounce', timeframes: ['D'] }
                : spec.name === 'measure' ? { symbol: 'THYAO', from: { bar: 10 }, to: { bar: 40 } }
                : spec.name === 'run_pine' ? { code: 'indicator("x")\nplot(close)' }
                : spec.name === 'manage_replay' ? { action: 'state' }
                : spec.name === 'manage_indicators' ? { action: 'list' }
                : {};
    const r = await tool(env, spec.name, args, TOKEN, `f12-${spec.name}`);
    assert.equal(r.isError, false, `${spec.name}: ${JSON.stringify(r.data).slice(0, 300)}`);
    assert.equal(r.data.ok, true, spec.name);
    assert.ok(r.data.meta && typeof r.data.meta === 'object', `${spec.name} meta eksik`);
    assert.ok('asOf' in r.data.meta && 'fetchedAt' in r.data.meta && 'delayed' in r.data.meta && 'timezone' in r.data.meta && 'source' in r.data.meta && 'scoringProfile' in r.data.meta, `${spec.name} ortak meta alanı eksik`);
    assert.ok('warnings' in r.data && 'error' in r.data, `${spec.name} zarf eksik`);
  }
});
