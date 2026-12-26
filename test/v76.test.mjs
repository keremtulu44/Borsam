// Borsam v7.6.0 — MCP Özgürlük Paketi regresyon kapısı (39 araç).
// Testler ağa çıkmaz: fetchFn enjekte edilir (yatay/sinüs serisi 240 bar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTool, MCP_TOOLS } from '../src/mcp.js';
import { CONTRACT_VERSION, AGENT_LIMITS } from '../src/lib/agent.js';
import { parseRule, SIGNAL_VARIABLES, SIGNAL_TEMPLATES, runSignalTest, buildSeries } from '../src/lib/signal.js';

function yahoo({ n = 240, base = 300 } = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    const cl = +(base + Math.sin(i / 7) * 6 + i * 0.06).toFixed(2);
    ts.push(nowSec - (n - i) * 86_400);
    o.push(+(cl - 0.6).toFixed(2));
    h.push(+(cl + 2.1).toFixed(2));
    l.push(+(cl - 2.0).toFixed(2));
    c.push(cl);
    v.push(150_000 + (i % 4) * 1_000);
  }
  return { chart: { result: [{ meta: { currency: 'TRY' }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null } };
}
const okFetch = async () => yahoo();
const parse = (res) => JSON.parse(res.content.find((c) => c.type === 'text').text);
const ctx = (extra = {}) => ({ role: 'full', fetchFn: okFetch, phoneStatus: async () => ({}), phoneCall: async () => ({ ok: true }), sessionId: 'v76', ...extra });

test('v7.6: 39 araç ve 10 yeni araç tools/list içinde', () => {
  assert.equal(MCP_TOOLS.length, 39);
  const names = MCP_TOOLS.map((t) => t.name);
  for (const n of ['get_chart_state', 'set_viewport', 'manage_replay', 'manage_indicators', 'run_pine', 'get_pine_output', 'test_signal', 'get_indicator_series', 'measure', 'get_confluence']) {
    assert.ok(names.includes(n), `${n} eksik`);
  }
  assert.equal(CONTRACT_VERSION, '2026-12-26.a4');
  assert.equal(AGENT_LIMITS.phoneCostPerMinute, 90);
});

test('v7.6: sinyal dili — şablon + ifade + bilinmeyen değişken reddi', () => {
  assert.ok(Object.keys(SIGNAL_TEMPLATES).length >= 10);
  for (const v of ['close', 'ema20', 'ema50', 'ema200', 'rsi14', 'macd', 'bbUpper', 'atr14', 'volume']) {
    assert.ok(SIGNAL_VARIABLES.includes(v), `${v} eksik`);
  }
  const bars = Array.from({ length: 260 }, (_, i) => ({ time: 1_700_000_000_000 + i * 86_400_000, open: 100, high: 101, low: 99, close: 100 + Math.sin(i / 9) * 8 + i * 0.05, volume: 1000 }));
  const series = buildSeries(bars);
  const ast = parseRule('cross(rsi14, 30) AND close > ema50');
  assert.equal(ast.kind, 'and');
  const sig = runSignalTest(bars, { rule: 'rsi_oversold_bounce', horizonBars: 10, direction: 'long' });
  assert.ok(sig.trades >= 0);
  assert.throws(() => parseRule('close > bilinmeyen12'), /bilinmeyen/i);
  assert.throws(() => parseRule('close > eval(1)'), /bilinmeyen|beklenmeyen/i);
});

test('v7.6: test_signal aracı rapor üretir, geçersiz kural signal_rule_invalid', async () => {
  const ok = parse(await runTool('test_signal', { symbol: 'THYAO', rule: 'ema_cross_up', horizonBars: 5 }, ctx()));
  assert.equal(ok.ok, true);
  assert.ok(Number.isFinite(ok.data.trades));
  assert.ok('winRatePct' in ok.data);
  const bad = parse(await runTool('test_signal', { symbol: 'THYAO', rule: 'close > olmayanDegisken' }, ctx()));
  assert.equal(bad.ok, false);
  assert.equal(bad.errorInfo?.code, 'signal_rule_invalid');
});

test('v7.6: get_indicator_series + measure sayısal çıktı', async () => {
  const s = parse(await runTool('get_indicator_series', { symbol: 'THYAO', indicators: ['rsi14'], tail: 10 }, ctx()));
  assert.equal(s.ok, true);
  const ind = s.data.indicators?.rsi14;
  assert.ok(ind, 'rsi14 çıktısı yok');
  assert.ok(Array.isArray(ind.tail) && ind.tail.length > 0);
  assert.ok(Number.isFinite(ind.last));
  const m = parse(await runTool('measure', { symbol: 'THYAO', from: { bar: 100 }, to: { bar: 160 } }, ctx()));
  assert.equal(m.ok, true);
  assert.equal(m.data.barsBetween, 60);
  assert.ok(Number.isFinite(m.data.distancePct));
});

test('v7.6: get_confluence kümeler + uyum üretir', async () => {
  const r = parse(await runTool('get_confluence', { symbol: 'THYAO', timeframes: ['D', '60'] }, ctx()));
  assert.equal(r.ok, true);
  assert.ok(Array.isArray(r.data.clusters));
  assert.ok(r.data.alignmentSummary && typeof r.data.alignmentSummary === 'object');
});

test('v7.6: get_candles pencere (from/to) + ters pencere hatası', async () => {
  const to = new Date(Date.now() - 20 * 86_400_000).toISOString();
  const from = new Date(Date.now() - 80 * 86_400_000).toISOString();
  const r = parse(await runTool('get_candles', { symbol: 'THYAO', timeframe: 'D', from, to }, ctx()));
  assert.equal(r.ok, true);
  assert.ok(r.data.window);
  const bad = parse(await runTool('get_candles', { symbol: 'THYAO', timeframe: 'D', from: to, to: from }, ctx()));
  assert.equal(bad.ok, false);
  assert.equal(bad.errorInfo?.code, 'invalid_value');
});

test('v7.6: asOfBar ile geçmişte analiz (asOfApplied)', async () => {
  const r = parse(await runTool('get_full_analysis', { symbol: 'THYAO', asOfBar: 150 }, ctx()));
  assert.equal(r.ok, true);
  assert.equal(r.meta?.asOfApplied, true);
});

test('v7.6: run_pine telefon yolu — görüntü bloklu başarı, readonly reddi', async () => {
  const phoneOk = async (method) => {
    if (method === 'run_pine') return { ok: true, scriptId: 's1', title: 'T', kind: 'indicator', plots: { x: 1 }, vars: {}, capture: { base64: 'QUJD', mimeType: 'image/jpeg' } };
    return { ok: true };
  };
  const res = await runTool('run_pine', { code: '//@version=5\nindicator("t")' }, ctx({ phoneCall: phoneOk }));
  assert.ok(res.content.some((c) => c.type === 'image'), 'image bloğu yok');
  const env = parse(res);
  assert.equal(env.ok, true);
  const ro = parse(await runTool('run_pine', { code: 'x' }, ctx({ role: 'readonly', phoneCall: phoneOk })));
  assert.equal(ro.ok, false);
});

test('v7.6: run_pine hata yolu pine_failed + düzeltme ipucu', async () => {
  const phoneErr = async () => ({ ok: false, code: 'pine_failed', error: 'Undeclared identifier' });
  const r = parse(await runTool('run_pine', { code: 'hatali kod' }, ctx({ phoneCall: phoneErr })));
  assert.equal(r.ok, false);
  assert.equal(r.errorInfo?.code, 'pine_failed');
  assert.match(JSON.stringify(r), /tekrarlamayın|tekrar/i);
});
