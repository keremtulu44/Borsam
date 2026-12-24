// H-01..H-12 doğrulama testleri: tek veri serisi, skor kalibrasyonu, render teyidi, kare metası.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleMcpJsonRpc, runTool, MCP_TOOLS } from '../src/mcp.js';
import { scanBist, ANALYSIS_LIMIT } from '../src/market.js';
import { scorecard } from '../src/lib/scorecard.js';
import { facts } from '../src/lib/analysis.js';
import { buildLlmsTxt } from '../src/guide.js';

function makeYahooJson(n = 220, base = 200, drift = 0.45) {
  const now = Math.floor(Date.now() / 1000);
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    ts.push(now - (n - i) * 86400);
    const cl = +(base + i * drift + Math.sin(i / 4) * 3.5).toFixed(2);
    o.push(+(cl - 0.6).toFixed(2));
    h.push(+(cl + 2.2).toFixed(2));
    l.push(+(cl - 2.0).toFixed(2));
    c.push(cl);
    v.push(200_000 + (i % 6 === 0 ? 350_000 : 10_000));
  }
  return { chart: { result: [{ meta: { currency: 'TRY' }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null } };
}

const fetchFn = async () => makeYahooJson(ANALYSIS_LIMIT);

test('get_full_analysis ve scan_bist aynı varlık için aynı skor, EMA ve temas sayısı üretir', async () => {
  const full = JSON.parse((await runTool('get_full_analysis', { symbol: 'THYAO' }, { role: 'readonly', fetchFn, phoneStatus: async () => ({}) })).content[0].text);
  const scan = await scanBist('bist30', { preset: 'all', limit: 30 }, { fetchFn });
  const row = scan.results.find((r) => r.code === 'THYAO');
  assert.ok(row);
  assert.equal(row.score, full.scorecard.score, 'H-02: skorlar eşleşmeli');
  assert.equal(row.ema50, full.facts.ema.ema50, 'H-08: EMA50 eşleşmeli');
  assert.equal(full.scorecard.scoringProfile, row.scoringProfile, 'skor profili eşleşmeli');
  assert.equal(full.meta.seriesLimit, ANALYSIS_LIMIT);
  assert.equal(typeof full.meta.cleanTailApplied, 'boolean');
  assert.equal(full.meta.dataQuality, 'ok');
  assert.ok(full.meta.asOf && full.meta.lastBarClosedAt && full.meta.sessionOpen && full.meta.sessionClose);
  assert.ok(full.meta.asOf && full.meta.fetchedAt && full.meta.timezone);
  const zone = full.supportResistance[0];
  const factZone = full.facts.bolgeler.find((z) => z.alt === zone.low && z.ust === zone.high);
  if (factZone) assert.equal(factZone.temas, zone.touches, 'H-03: temas sayısı eşleşmeli');
});

test('hacim teyidi yokken skor 85 ile sınırlanır ve confidence eklenir (H-07)', () => {
  const bars = [];
  for (let i = 0; i < 220; i++) {
    const close = 200 + i * 0.5 + Math.sin(i / 11) * 14;
    bars.push({ time: 1735689600000 + i * 86400000, open: close - 0.6, high: close + 2, low: close - 2, close, volume: 0 });
  }
  const sc = scorecard(bars);
  assert.equal(sc.volumeConfirmed, false);
  assert.equal(sc.capped, true);
  assert.ok(sc.score <= 85, `skor 85 üstünde: ${sc.score}`);
  assert.match(sc.label, /hacim teyidi yok/);
  assert.ok(sc.confidence >= 0 && sc.confidence <= 100);
});

test('ardisikMum kapanış→kapanış ile son mum yönünü ayrı raporlar (H-10)', () => {
  const bars = [];
  for (let i = 0; i < 60; i++) {
    const close = 200 + i;
    bars.push({ time: 1735689600000 + i * 86400000, open: close - 1, high: close + 1, low: close - 1, close, volume: 1000 });
  }
  // Son mum kapanışı öncekinden yüksek ama gövdesi düşük (açılış > kapanış).
  bars.at(-1).open = bars.at(-1).close + 1;
  const f = facts(bars);
  assert.equal(f.ardisikMum.yon, 'yükseliş');
  assert.equal(f.ardisikMum.sonYon, 'düşüş');
  assert.equal(f.ardisikMum.olculen, 'kapanis-kapanis');
});

test('drawn/rendered = 0 ise draw_layer render_failed döner (H-01)', async () => {
  const phoneCall = async () => ({ ok: true, drawn: 0, rendered: 0, summary: 'Tepeler ve dipler...' });
  const res = await handleMcpJsonRpc(
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'draw_layer', arguments: { layer: 'yapi' } } },
    { role: 'full', phoneCall, phoneStatus: async () => ({}) },
  );
  const data = JSON.parse(res.result.content[0].text);
  assert.equal(res.result.isError, true);
  assert.equal(data.ok, false);
  assert.equal(data.error, 'render_failed');
  assert.equal(data.rendered, 0);

  const okRes = await handleMcpJsonRpc(
    { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'draw_layer', arguments: { layer: 'yapi' } } },
    { role: 'full', phoneCall: async () => ({ ok: true, drawn: 6, rendered: 6 }), phoneStatus: async () => ({}) },
  );
  const okData = JSON.parse(okRes.result.content[0].text);
  assert.notEqual(okRes.result.isError, true);
  assert.equal(okData.meta.phoneRenderConfirmed, true);
});

test('capture_chart_image kare tazeliği ve hash meta bilgisi taşır (H-05)', async () => {
  const old = new Date(Date.now() - 12_000).toISOString();
  const phoneCall = async () => ({ base64: 'AAAA', mimeType: 'image/jpeg', symbol: 'BIST:THYAO', timeframe: 'D', bytes: 3, capturedAt: old, deviceClock: old, timezone: 'Europe/Istanbul', frameHash: 'abc123' });
  const res = await handleMcpJsonRpc(
    { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'capture_chart_image', arguments: {} } },
    { role: 'full', phoneCall, phoneStatus: async () => ({}) },
  );
  const meta = JSON.parse(res.result.content[1].text);
  assert.equal(meta.stale, true);
  assert.equal(meta.frameHash, 'abc123');
  assert.equal(meta.timezone, 'Europe/Istanbul');
  assert.ok(meta.warnings.length >= 1);
});

test('User-Agent / 1010 ve clean ön ayarı dokümante edilir, şema günceldir (H-06, H-04)', () => {
  const txt = buildLlmsTxt('https://borsam-mcp.workers.dev');
  assert.match(txt, /1010/);
  assert.match(txt, /User-Agent/);
  assert.match(txt, /"clean"/);
  const drawTool = MCP_TOOLS.find((t) => t.name === 'draw_layer');
  assert.ok(drawTool.inputSchema.properties.layer.enum.includes('clean'));
  assert.equal(drawTool.inputSchema.properties.clipToViewport.default, true);
});
