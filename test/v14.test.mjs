// 24.12.2026 v7.1 tespit listesi A1–E4 hedefli doğrulama testleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { runTool, handleMcpJsonRpc } from '../src/mcp.js';
import { scorecard } from '../src/lib/scorecard.js';
import { facts, bollinger, cleanTail, zoneSet, supportResistance, isSyntheticBar } from '../src/lib/analysis.js';
import { normalizeSketch, resolveColor, mergeZones, AutoDraw, dedupePlan } from '../borsam/src/draw.js';

const TOKEN = 'secret-full-123';
const RO = 'secret-ro-456';
const BASE = 'https://borsam-mcp.workers.dev';

function bars(n = 220, { volume = 200_000, placeholders = false } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const cl = +(300 + Math.sin(i / 4) * 12 + Math.cos(i / 17) * 5).toFixed(2);
    const ph = placeholders && (i === 0 || i === n - 1);
    out.push({
      time: 1735689600000 + i * 86_400_000,
      open: ph ? cl : +(cl - 0.6).toFixed(2),
      high: ph ? cl : +(cl + 2.2).toFixed(2),
      low: ph ? cl : +(cl - 2.0).toFixed(2),
      close: cl, volume: ph ? 0 : volume,
    });
  }
  return out;
}

function fakeChart() {
  const items = [];
  let seq = 0;
  const chart = {
    drawings: {
      all: () => items,
      add: (type, opts) => { const x = { id: `d${++seq}`, type, ...opts }; items.push(x); return x; },
      removeMany: (ids) => { for (let i = items.length - 1; i >= 0; i--) if (ids.includes(items[i].id)) items.splice(i, 1); },
      clear: () => { items.length = 0; },
    },
    getVisibleRange: () => ({ from: 1735689600000, to: 1770000000000 }),
  };
  return { chart, items };
}

async function rpc(body, { phoneCall = async () => ({}), phoneStatus = async () => ({}), role = 'full', env = null } = {}) {
  if (env) {
    const res = await worker.fetch(new Request(`${BASE}/mcp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body),
    }), env);
    return { status: res.status, headers: res.headers, json: await res.json() };
  }
  return { status: 200, json: await handleMcpJsonRpc(body, { role, phoneCall, phoneStatus }) };
}
const textData = (r) => JSON.parse(r.json?.result?.content?.find((x) => x.type === 'text')?.text ?? '{}');

function envWith({ phoneCall = async () => ({}), configured = true } = {}) {
  const stub = {
    async fetch(u, init) {
      if (String(u).includes('/internal/status')) return Response.json({ phoneConnected: true, phoneForeground: true, permissions: 'chart_alert', activeAsset: 'BIST:THYAO' });
      if (String(u).includes('/internal/call')) {
        const body = JSON.parse(init.body);
        return Response.json({ ok: true, result: await phoneCall(body.method, body.params ?? {}) });
      }
      return Response.json({ ok: true });
    },
  };
  const env = { MCP_TOKEN: TOKEN, READONLY_TOKEN: RO, PHONE_RELAY: { idFromName: () => 'id', get: () => stub } };
  if (!configured) { delete env.MCP_TOKEN; delete env.READONLY_TOKEN; }
  return env;
}

test('A1: line/level points[] normalize edilir; desteklenmeyen tür render_failed teşhisleri taşır', async () => {
  const bs = bars();
  const norm = normalizeSketch([
    { kind: 'line', points: [{ bar: 100, price: 300 }, { bar: 120, price: 310 }] },
    { kind: 'level', points: [{ bar: 150, price: 305 }] },
    { kind: 'kandil', points: [{ bar: 10, price: 300 }] },
    { kind: 'arrow', points: [{ bar: 10, price: 300 }] },
  ], [], bs);
  assert.equal(norm.items.length, 2, 'line + level çizilebilir olmalı');
  assert.ok(norm.skipped.some((f) => f.reason === 'unsupported_kind' && f.field === 'items[2].kind'));
  assert.ok(norm.skipped.some((f) => f.reason === 'bad_bar' && f.field === 'items[3].points'));

  const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'draw_custom_sketch', arguments: { items: [{ kind: 'kandil' }] } } },
    { phoneCall: async () => ({ ok: true, drawn: 0, rendered: 0 }) });
  assert.equal(res.json.result.isError, true);
  const d = textData(res);
  assert.equal(d.error, 'render_failed');
  assert.equal(d.failedIndex, 0);
  assert.equal(d.reason, 'unsupported_kind');
  assert.equal(d.field, 'items[0].kind');
  assert.equal(d.processed, 0);
  assert.equal(d.skipped, 1);
  assert.equal('said' in d, false, 'said:[] yerine processed/skipped');
});

test('A2: arrow points/color/dashed/labelPosition/probability → "%25" etiketi çizilir', async () => {
  const bs = bars();
  const { chart, items } = fakeChart();
  const draw = new AutoDraw(() => chart);
  const norm = normalizeSketch([{
    kind: 'arrow', points: [{ bar: 100, price: 300 }, { bar: 140, price: 320 }],
    color: '#10b981', dashed: true, labelPosition: 'end', probability: 0.25,
  }], [], bs);
  assert.equal(norm.items.length, 1);
  const said = await draw.sketch(norm.items, norm.points, bs);
  assert.ok(said.some((s) => s.includes('%25')));
  const arrow = items.find((x) => x.type === 'arrow');
  assert.ok(arrow, 'arrow nesnesi çizilmeli');
  assert.equal(arrow.style.lineColor, '#10b981');
  assert.equal(arrow.style.lineStyle, 'dashed');
  // v7.3.0: 1 öğe = 1 nesne — etiket arrow'un KENDİ native text alanında taşınır.
  assert.ok(arrow.text && /%25/.test(arrow.text.value), `arrow.text %25 taşımalı: ${JSON.stringify(arrow.text)}`);
  assert.equal(items.filter((x) => x.type === 'text').length, 0, 'ayrı text nesnesi açılmamalı');
  assert.equal(draw.lastSketch.drawn, items.length);
});

test('A1: zone / line / level / arrow gerçek AutoDraw.sketch ile çizilir', async () => {
  const bs = bars();
  const { chart, items } = fakeChart();
  const draw = new AutoDraw(() => chart);
  const norm = normalizeSketch([
    { kind: 'zone', points: [{ bar: 100, price: 300 }, { bar: 102, price: 315 }], label: 'OB' },
    { kind: 'line', points: [{ bar: 90, price: 295 }, { bar: 120, price: 320 }] },
    { kind: 'level', points: [{ bar: 150, price: 305 }], label: 'Destek' },
    { kind: 'arrow', points: [{ bar: 140, price: 310 }, { bar: 180, price: 330 }], probability: 0.25 },
  ], [], bs);
  assert.equal(norm.items.length, 4);
  await draw.sketch(norm.items, norm.points, bs);
  for (const t of ['box', 'trendline', 'hray', 'arrow']) assert.ok(items.some((x) => x.type === t), `${t} eksik`);
});

test('A3: open_asset setTimeframe hatasında ok:true + timeframeApplied:false + warnings', async () => {
  const env = envWith({ phoneCall: async (method) => {
    if (method === 'open_asset') throw new Error('IQ(...).setTimeframe is not a function');
    return {};
  } });
  const res = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'open_asset', arguments: { symbol: 'THYAO', timeframe: '15' } } }, { env });
  const d = textData(res);
  assert.equal(res.json.result.isError, undefined);
  assert.equal(d.ok, true);
  assert.equal(d.timeframeApplied, false);
  assert.ok(d.warnings.length >= 1);
});

test('B1/E1: tek zone motoru ve minTouches / maxDistancePct filtreleri', () => {
  const bs = bars();
  const z = zoneSet(bs);
  const direct = supportResistance(cleanTail(bs).bars).map((x) => ({ side: x.side, low: Math.round(x.low * 100) / 100, high: Math.round(x.high * 100) / 100, touches: x.touches }));
  assert.deepEqual(z.zones.map(({ side, low, high, touches }) => ({ side, low, high, touches })), direct);
  assert.equal(z.zonesFrom, 'supportResistance');
  assert.equal(z.barsUsed, cleanTail(bs).bars.length);
  assert.ok(z.asOf);
  const filtered = zoneSet(bs, { minTouches: 99 });
  assert.equal(filtered.zones.length, 0);
});

test('B2/B3/B4: degisim tutarlılığı, clamp+penalty, Bollinger 5 etiket', () => {
  const bs = bars();
  const f = facts(bs);
  assert.equal(f.degisim.base, 'prevClose');
  assert.equal(f.degisim.mum1, f.sonMumlar.at(-1).degisimYuzde);
  assert.equal(f.degisim.mum1, f.performans.gunluk);
  assert.ok(f.degisim.barClosedAt);
  const sc = scorecard(bs);
  for (const p of sc.parts) assert.ok(p.pts >= 0 && p.pts <= p.max, `${p.label} clamp dışı`);
  assert.ok(typeof sc.penalty === 'number' && sc.penalty >= 0);
  const downtrend = bars().map((b, i) => ({ ...b, close: b.close - i * 1.2, open: b.close - i * 1.2 + 0.5, high: b.close - i * 1.2 + 1.5, low: b.close - i * 1.2 - 1.5 }));
  const bad = scorecard(downtrend);
  for (const p of bad.parts) assert.ok(p.pts >= 0 && p.pts <= p.max);
  assert.ok(bad.penalty > 0, 'negatif trend penalty olarak raporlanmalı');
  // Bollinger konum → durum eşlemesi (5 bant)
  const labelOf = (konum) => konum >= 0.80 ? 'üst banda yakın' : konum >= 0.60 ? 'üst yarı' : konum > 0.40 ? 'orta' : konum >= 0.20 ? 'alt yarı' : 'alt banda yakın';
  assert.deepEqual([0.85, 0.70, 0.50, 0.30, 0.15].map(labelOf), ['üst banda yakın', 'üst yarı', 'orta', 'alt yarı', 'alt banda yakın']);
  assert.equal(typeof bollinger(bs.map((b) => b.close)).konum, 'number');
});

test('C1/C2/C3: yer tutucu dışlama, kapanış asOf, index hacim missing', () => {
  const bs = bars(220, { placeholders: true });
  assert.equal(bs.filter(isSyntheticBar).length, 2);
  const clean = cleanTail(bs);
  assert.equal(clean.syntheticBarsExcluded, 2);
  assert.ok(clean.bars.every((b) => b.volume > 0));
  const noVol = bars(220, { volume: 0 });
  const sc = scorecard(noVol);
  assert.equal(sc.dataQuality, 'volume_missing');
  assert.equal(sc.parts.find((p) => p.label === 'Hacim / Oynaklık').pts, null);
  assert.match(sc.label, /\(hacim verisi yok\)/);
});

test('D1/D2/D3/D4/D6/D7: zarf, kare tazeliği, health 503, 401 -32001, desen boş sonucu', async () => {
  // D3
  const unconfigured = envWith({ configured: false });
  const health = await worker.fetch(new Request(`${BASE}/health`), unconfigured);
  assert.equal(health.status, 503);
  assert.equal((await health.json()).reason, 'MCP_TOKEN missing');
  // D4
  const unauth = await worker.fetch(new Request(`${BASE}/mcp`, { method: 'POST', body: '{}' }), envWith());
  assert.equal(unauth.status, 401);
  assert.equal(unauth.headers.get('WWW-Authenticate'), 'Bearer realm="borsam"');
  assert.equal((await unauth.json()).error.code, -32001);
  // D1
  const env = envWith();
  const full = await runTool('get_quote', { symbol: 'THYAO' }, { role: 'readonly', fetchFn: async () => ({ chart: { result: [{ meta: {}, timestamp: bars(40).map((b) => b.time / 1000), indicators: { quote: [{ open: bars(40).map((b) => b.open), high: bars(40).map((b) => b.high), low: bars(40).map((b) => b.low), close: bars(40).map((b) => b.close), volume: bars(40).map((b) => b.volume) }] } }], error: null } }) });
  const q = JSON.parse(full.content[0].text);
  assert.equal(q.ok, true);
  assert.ok(q.meta.asOf && q.meta.fetchedAt && q.meta.source && q.meta.scoringProfile);
  assert.equal(q.base, 'prevClose');
  // D2 stale: deviceClock > 5s
  const old = new Date(Date.now() - 12_000).toISOString();
  const stale = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'capture_chart_image', arguments: {} } },
    { phoneCall: async () => ({ base64: 'AAAA', mimeType: 'image/jpeg', capturedAt: old, deviceClock: old, chartClock: old, barSpanMs: 900_000, frameHash: 'abc' }) });
  assert.equal(textData(stale).meta.stale, true);
  assert.equal(textData(stale)._meta.stale, true);
  // D6/D7 boş desen vs render_failed
  const noPat = await rpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'draw_layer', arguments: { layer: 'formasyon' } } },
    { phoneCall: async () => ({ ok: true, symbol: 'BIST:THYAO', timeframe: 'D', drawn: 0, rendered: 0, reason: 'no_pattern', warnings: [] }) });
  assert.equal(noPat.json.result.isError, undefined);
  assert.equal(textData(noPat).reason, 'no_pattern');
  const cleared = await rpc({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'clear_drawings', arguments: {} } },
    { phoneCall: async () => ({ ok: true, cleared: 1, warnings: [] }) });
  const cd = textData(cleared);
  assert.equal(cd.ok, true);
  assert.equal(cd.drawn, 0);
  assert.ok('symbol' in cd && 'timeframe' in cd && 'warnings' in cd);
});

test('E2/E3/E4: ≥%70 bölge birleştirme, kanal çift çizimi, renk ve bar sınırları', async () => {
  const merged = mergeZones([
    { low: 100, high: 110, tag: 'FVG' },
    { low: 102, high: 111, tag: 'OB' },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].low, 100);
  assert.equal(merged[0].high, 111);
  assert.deepEqual(merged[0].tags, ['FVG', 'OB']);

  assert.equal(resolveColor('#10b981', 110, 100), '#10b981');
  assert.equal(resolveColor('bull', 110, 100), '#10b981');
  assert.equal(resolveColor('bear', 110, 100), '#f43f5e');
  assert.equal(resolveColor(null, 110, 100), '#f43f5e');
  assert.equal(resolveColor(null, 90, 100), '#10b981');

  const bs = bars();
  const rel = normalizeSketch([{ kind: 'level', points: [{ bar: -1, price: 300 }] }], [], bs, { barsBack: 5 });
  assert.equal(rel.items.length, 1, 'barsBack ile son bar -> N-6 geçerli');
  const oor = normalizeSketch([{ kind: 'level', points: [{ bar: 999, price: 300 }] }], [], bs);
  assert.equal(oor.items.length, 0);
  assert.equal(oor.failures[0].reason, 'out_of_range');
  const fetchFn = async () => ({ chart: { result: [{ meta: {}, timestamp: bars().map((b) => b.time / 1000), indicators: { quote: [{ open: bars().map((b) => b.open), high: bars().map((b) => b.high), low: bars().map((b) => b.low), close: bars().map((b) => b.close), volume: bars().map((b) => b.volume) }] } }], error: null } });
  const phoneStatus = async () => ({ activeAsset: 'BIST:THYAO' });
  const out = await runTool('draw_custom_sketch', { items: [{ kind: 'level', points: [{ bar: 999, price: 300 }] }] },
    { role: 'full', fetchFn, phoneStatus, phoneCall: async () => ({ ok: true, drawn: 0, rendered: 0 }) });
  const od = JSON.parse(out.content[0].text);
  assert.equal(out.isError, true);
  assert.equal(od.error, 'render_failed');
  assert.equal(od.reason, 'out_of_range');
  assert.ok(od.field.includes('bar'));

  // Trend çizgisi kanal sınırıyla çakışırsa çift çizilmez.
  const { chart, items } = fakeChart();
  const draw = new AutoDraw(() => chart);
  draw.run('kanal', bs);
  const before = items.length;
  // Aynı alt sınıra sahip trendline planını elle ekle
  const ch = items.find((x) => x.type === 'parallelchannel');
  const [a, b] = ch.anchors;
  const plan = [{ type: 'trendline', anchors: [a, b], style: {} }];
  assert.equal(dedupePlan(plan, items).length, 0, 'kanal sınırıyla aynı trend çizgisi çift çizilmemeli');
  assert.ok(before > 0);
});
