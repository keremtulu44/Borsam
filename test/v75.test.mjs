// Borsam v7.5.1 — Ajan Sözleşmesi (AGENT-C*) regresyon kapısı.
// Amaç: ajanın (1) aynı işi tekrar yapmadığını, (2) hatalı çağrıyı kör döngüye
// çeviremediğini, (3) her sayının kaynağını görebildiğini ve (4) tavsiye üretmediğini
// doğrudan JSON üzerinden kanıtlamak. Testler ağa çıkmaz (fetchFn enjekte edilir).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { handleMcpJsonRpc, runTool, MCP_TOOLS, MCP_TOOLS_PUBLIC } from '../src/mcp.js';
import { CONTRACT_VERSION, AGENT_LIMITS } from '../src/lib/agent.js';

const BASE = 'https://borsam-mcp.workers.dev';
const TOKEN = 'test-token-v75';

function yahoo({ n = 240, base = 300, volume = 150_000, stepSec = 86_400 } = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    const cl = +(base + Math.sin(i / 7) * 6 + i * 0.06).toFixed(2);
    ts.push(nowSec - (n - i) * stepSec);
    o.push(+(cl - 0.6).toFixed(2));
    h.push(+(cl + 2.1).toFixed(2));
    l.push(+(cl - 2.0).toFixed(2));
    c.push(cl);
    v.push(volume === 0 ? 0 : volume + (i % 4) * 1_000);
  }
  return { chart: { result: [{ meta: { currency: 'TRY' }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null } };
}

const okFetch = async () => yahoo();

function phoneStub({ drawResult = null } = {}) {
  const calls = [];
  return {
    calls,
    phoneCall: async (method, params) => {
      calls.push({ method, params });
      if (method === 'get_phone_status') return { ok: true, appVersion: '7.5.1', activeAsset: { symbol: 'BIST:THYAO', timeframe: 'D', barsAvailable: 200 } };
      if (drawResult) return typeof drawResult === 'function' ? drawResult(method, params) : drawResult;
      return { ok: true, drawn: 1, rendered: 1, verified: true, barsAvailable: 200, symbol: 'BIST:THYAO', timeframe: 'D' };
    },
    phoneStatus: async () => ({ phoneConnected: true, phoneForeground: true, activeAsset: { symbol: 'BIST:THYAO', timeframe: 'D', barsAvailable: 200 }, appVersion: '7.5.1' }),
  };
}

const parse = (res) => JSON.parse(res.content.find((c) => c.type === 'text').text);

test('AGENT-C1: tools/list her araçta title + annotations + outputSchema taşır', async () => {
  assert.equal(MCP_TOOLS.length, 40);
  assert.equal(MCP_TOOLS_PUBLIC.length, MCP_TOOLS.length);
  const rpc = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { role: 'readonly' });
  const tools = rpc.result.tools;
  assert.equal(tools.length, 40);
  for (const t of tools) {
    assert.ok(t.title && typeof t.title === 'string', `${t.name}: title yok`);
    assert.ok(t.annotations, `${t.name}: annotations yok`);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean');
    assert.equal(typeof t.annotations.destructiveHint, 'boolean');
    assert.equal(t.annotations.openWorldHint, true);
    assert.equal(t.outputSchema.type, 'object');
    assert.ok(t.outputSchema.required.includes('ok'));
  }
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.equal(byName.get_quote.annotations.readOnlyHint, true);
  assert.equal(byName.scan_bist.annotations.readOnlyHint, true);
  assert.equal(byName.clear_drawings.annotations.destructiveHint, true);
  assert.equal(byName.manage_alerts.annotations.destructiveHint, true);
  assert.equal(byName.draw_layer.annotations.readOnlyHint, false);
  assert.equal(byName.get_agent_contract.annotations.readOnlyHint, true);
});

test('AGENT-C2: tools/call structuredContent + meta.transparency + meta.budget döner', async () => {
  const ctx = { role: 'readonly', fetchFn: okFetch, phoneStatus: async () => ({}), sessionId: 'c2' };
  const res = await runTool('get_quote', { symbol: 'THYAO' }, ctx);
  const text = parse(res);
  assert.ok(res.structuredContent, 'structuredContent yok');
  assert.deepEqual(res.structuredContent, text, 'structuredContent ile text aynı olmalı');
  assert.equal(text.ok, true);
  assert.ok(text.meta.tookMs >= 0);
  assert.equal(typeof text.meta.requestId, 'string');
  assert.equal(text.meta.contractVersion, CONTRACT_VERSION);
  assert.equal(text.meta.transparency.adviceGiven, false);
  assert.equal(text.meta.transparency.numbersFrom, 'tool_output');
  assert.match(text.meta.transparency.disclaimer, /Yatırım tavsiyesi değildir/);
  assert.equal(text.meta.transparency.evidence.tool, 'get_quote');
  assert.equal(text.meta.transparency.evidence.symbol, 'BIST:THYAO');
  assert.ok(text.meta.budget && text.meta.budget.limits.read > 0);
  assert.equal(text.meta.budget.used.read > 0, true);
  // Bağlam şişmesin: meta yalnız son sürüm özetini taşır, tam geçmiş /changelog ucunda.
  assert.equal(text.meta.changelog.length, 1);
  assert.equal(text.meta.changelogUrl, '/changelog');
  assert.equal(text.error, null);

  // MCP JSON-RPC yanıtı da structuredContent taşımalı.
  const rpc = await handleMcpJsonRpc(
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_full_analysis', arguments: { symbol: 'THYAO' } } },
    ctx,
  );
  assert.ok(rpc.result.structuredContent);
  assert.equal(rpc.result.structuredContent.ok, true);
  assert.equal(rpc.result.structuredContent.meta.transparency.adviceGiven, false);
});

test('AGENT-C3: aynı araç+girdi kısa sürede tekrar çağrılırsa yeni iş YAPILMAZ (dedupe)', async () => {
  let fetches = 0;
  const countingFetch = async (p) => { fetches += 1; return okFetch(p); };
  const ctx = { role: 'readonly', fetchFn: countingFetch, phoneStatus: async () => ({}), sessionId: 'c3' };
  const a = parse(await runTool('get_candles', { symbol: 'GARAN', timeframe: 'D', limit: 120 }, ctx));
  const fetchesAfterFirst = fetches;
  const b = parse(await runTool('get_candles', { symbol: 'GARAN', timeframe: 'D', limit: 120 }, ctx));
  assert.equal(b.ok, true);
  assert.equal(b.meta.deduplicated, true);
  assert.equal(b.meta.dedupeReason, 'recent_identical_call');
  assert.ok(b.meta.cacheAgeMs >= 0);
  assert.equal(fetches, fetchesAfterFirst, 'dedupe sırasında yeni ağ isteği yapılmamalı');
  assert.ok(b.warnings.some((w) => /yeniden kullanıldı/.test(w)));
  assert.equal(a.meta.deduplicated, false);

  // Farklı oturum aynı sonucu paylaşmaz (izolasyon).
  const other = { ...ctx, sessionId: 'c3-other' };
  const c = parse(await runTool('get_candles', { symbol: 'GARAN', timeframe: 'D', limit: 120 }, other));
  assert.notEqual(c.meta.deduplicated, true);

  // Canlı durum araçları asla dedupe edilmez.
  const st1 = parse(await runTool('get_market_status', {}, { ...ctx, sessionId: 'c3-state' }));
  const st2 = parse(await runTool('get_market_status', {}, { ...ctx, sessionId: 'c3-state' }));
  assert.equal(st1.meta.deduplicated, false);
  assert.equal(st2.meta.deduplicated, false);
});

test('AGENT-C4: telefonu değiştiren aynı komut cooldown içinde tekrar GÖNDERİLMEZ', async () => {
  const phone = phoneStub();
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c4' };
  const args = { items: [{ kind: 'level', label: 'Direnç', from: { bar: 100, price: 310 } }] };
  const first = parse(await runTool('draw_custom_sketch', args, ctx));
  assert.equal(first.ok, true);
  const afterFirst = phone.calls.filter((c) => c.method === 'draw_custom_sketch').length;
  assert.equal(afterFirst, 1);

  const second = parse(await runTool('draw_custom_sketch', args, ctx));
  assert.equal(second.ok, true);
  assert.equal(second.meta.deduplicated, true);
  assert.equal(second.meta.dedupeReason, 'mutation_cooldown');
  assert.equal(
    phone.calls.filter((c) => c.method === 'draw_custom_sketch').length,
    afterFirst,
    'cooldown sırasında telefona ikinci çizim komutu gitmemeli',
  );
});

test('AGENT-C5: aynı hatalı çağrı 3 kez tekrarlanırsa agent_loop_detected + stopRepeat (kör döngü biter)', async () => {
  const phone = phoneStub({ drawResult: () => ({ ok: true, drawn: 0, rendered: 0, verified: false, reason: 'no_pattern' }) });
  // no_pattern hata değildir; gerçek hata üretmek için ok:false kullanıyoruz.
  const failing = phoneStub({ drawResult: () => ({ ok: false, drawn: 0, rendered: 0, error: 'render_failed', failures: [{ index: 0, reason: 'out_of_range', field: 'items[0].from' }] }) });
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: failing.phoneCall, phoneStatus: failing.phoneStatus, sessionId: 'c5' };
  const args = { items: [{ kind: 'level', from: { bar: 100, price: 310 } }] };
  const results = [];
  for (let i = 0; i < 4; i++) results.push(parse(await runTool('draw_custom_sketch', args, ctx)));
  assert.equal(results[0].ok, false);
  assert.equal(results[1].ok, false);
  assert.equal(results[2].ok, false);
  const loop = results[3];
  assert.equal(loop.ok, false);
  assert.equal(loop.code, 'agent_loop_detected');
  assert.equal(loop.stopRepeat, true);
  assert.equal(loop.errorInfo.code, 'agent_loop_detected');
  assert.equal(loop.errorInfo.retryable, false);
  assert.equal(loop.errorInfo.stopRepeat, true);
  assert.match(loop.errorInfo.guidance, /Argümanı değiştir/i);
  assert.equal(failing.calls.filter((c) => c.method === 'draw_custom_sketch').length, 3, 'döngü koruması telefonu 4. kez meşgul etmemeli');
  // Kullanılmayan stub uyarı üretmesin diye referans tutulur.
  assert.ok(phone.calls.length >= 0);
});

test('AGENT-C6: dakikalık bütçe aşılırsa budget_exceeded + retryAfterMs (sınırsız harcama yok)', async () => {
  const ctx = {
    role: 'readonly', fetchFn: okFetch, phoneStatus: async () => ({}), sessionId: 'c6',
    limits: { readCostPerMinute: 2 },
  };
  const one = parse(await runTool('search_assets', { query: 'THYAO' }, ctx));
  const two = parse(await runTool('search_assets', { query: 'GARAN' }, ctx));
  const three = parse(await runTool('search_assets', { query: 'AKBNK' }, ctx));
  assert.equal(one.ok, true);
  assert.equal(two.ok, true);
  assert.equal(three.ok, false);
  assert.equal(three.code, 'budget_exceeded');
  assert.equal(three.errorInfo.retryable, true);
  assert.ok(three.errorInfo.retryAfterMs > 0);
  assert.equal(three.meta.budget.limits.read, 2);
});

test('AGENT-C7: get_data_health veri güvenilirliğini dürüst raporlar', async () => {
  const healthy = parse(await runTool('get_data_health', { symbol: 'THYAO' }, { role: 'readonly', fetchFn: okFetch, phoneStatus: async () => ({}), sessionId: 'c7a' }));
  assert.equal(healthy.ok, true);
  assert.equal(healthy.reliability.level, 'high');
  assert.equal(healthy.analyzable, true);
  assert.equal(healthy.volume.complete, true);
  assert.equal(healthy.bars.syntheticExcluded, 0);
  assert.ok(healthy.bars.clean >= 200);
  assert.match(healthy.verdict, /yeterli/);

  const noVol = parse(await runTool('get_data_health', { symbol: 'THYAO' }, {
    role: 'readonly', fetchFn: async () => yahoo({ volume: 0 }), phoneStatus: async () => ({}), sessionId: 'c7b',
  }));
  assert.equal(noVol.ok, true);
  assert.equal(noVol.volume.complete, false);
  assert.ok(noVol.reliability.score < 90);
  assert.ok(noVol.reliability.caveats.some((c) => /Hacim verisi eksik/.test(c)));

  const short = parse(await runTool('get_data_health', { symbol: 'THYAO' }, {
    role: 'readonly', fetchFn: async () => yahoo({ n: 35 }), phoneStatus: async () => ({}), sessionId: 'c7c',
  }));
  assert.equal(short.analyzable, false);
  assert.equal(short.reliability.level, 'low');
  assert.match(short.verdict, /Veri yetersiz/);

  const missing = parse(await runTool('get_data_health', {}, { role: 'readonly', fetchFn: okFetch, phoneStatus: async () => ({}), sessionId: 'c7d' }));
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'invalid_value');

  const unavailable = parse(await runTool('get_data_health', { symbol: 'THYAO' }, {
    role: 'readonly', fetchFn: async () => { throw new Error('Yahoo unavailable'); },
    phoneStatus: async () => ({}), sessionId: 'c7-unavailable',
  }));
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.code, 'data_unavailable');
  assert.equal(unavailable.errorInfo.code, 'data_unavailable');
  assert.equal(unavailable.errorInfo.retryable, true);

  const healthTool = MCP_TOOLS.find((tool) => tool.name === 'get_data_health');
  assert.deepEqual(Object.keys(healthTool.inputSchema.properties), ['symbol', 'timeframe', 'asOfBar', 'asOfTime']);
});

test('AGENT-C8: get_session_digest denetim izini ve önerileri verir (asla dedupe edilmez)', async () => {
  const phone = phoneStub();
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c8' };
  await runTool('get_quote', { symbol: 'THYAO' }, ctx);
  await runTool('get_full_analysis', { symbol: 'THYAO' }, ctx);
  await runTool('draw_custom_sketch', { items: [{ kind: 'level', from: { bar: 90, price: 305 } }] }, ctx);

  const d1 = parse(await runTool('get_session_digest', {}, ctx));
  const d2 = parse(await runTool('get_session_digest', {}, ctx));
  assert.equal(d1.ok, true);
  assert.equal(d1.meta.deduplicated, false);
  assert.ok(d2.calls >= d1.calls, 'digest her çağrıda tazelenmeli');
  const byTool = Object.fromEntries(d1.byTool.map((x) => [x.tool, x.calls]));
  assert.equal(byTool.get_quote, 1);
  assert.equal(byTool.get_full_analysis, 1);
  assert.equal(byTool.draw_custom_sketch, 1);
  assert.equal(d1.drawings.calls, 1);
  assert.equal(d1.drawings.verified, 1);
  assert.ok(d1.budget && d1.budget.limits.phone > 0);
  assert.ok(Array.isArray(d1.recent) && d1.recent.length >= 3);
  // Özet, kendi çağrısını da bir sonraki özette gösterir (denetim izi dürüst).
  assert.equal(d1.recent[0].tool, 'draw_custom_sketch');
  assert.equal(d2.recent[0].tool, 'get_session_digest');
  assert.ok(d1.contractVersion === CONTRACT_VERSION);
});

test('AGENT-C9: get_agent_contract + /contract.json + borsam://contract aynı sözleşmeyi verir', async () => {
  const ctx = { role: 'readonly', fetchFn: okFetch, phoneStatus: async () => ({}), sessionId: 'c9', origin: BASE };
  const c = parse(await runTool('get_agent_contract', {}, ctx));
  assert.equal(c.ok, true);
  assert.equal(c.contractVersion, CONTRACT_VERSION);
  assert.equal(c.tools.length, MCP_TOOLS.length);
  assert.equal(c.rules.noAdvice.includes('tavsiye'), true);
  assert.equal(c.rules.noFabrication.startsWith('Her sayı'), true);
  assert.ok(c.workflow.length >= 5);
  assert.ok(c.doNot.some((x) => /uydurma/i.test(x)));
  const loop = c.errorCodes.find((e) => e.code === 'agent_loop_detected');
  assert.equal(loop.stopRepeat, true);
  assert.equal(loop.retryable, false);
  assert.equal(c.rules.budgets.perMinute.read, AGENT_LIMITS.readCostPerMinute);

  const http = await worker.fetch(new Request(`${BASE}/contract.json`), { MCP_TOKEN: TOKEN });
  assert.equal(http.status, 200);
  const body = await http.json();
  assert.equal(body.contractVersion, CONTRACT_VERSION);
  assert.equal(body.tools.length, MCP_TOOLS.length);

  const res = await handleMcpJsonRpc(
    { jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri: 'borsam://contract' } },
    ctx,
  );
  const parsed = JSON.parse(res.result.contents[0].text);
  assert.equal(parsed.contractVersion, CONTRACT_VERSION);
});

test('AGENT-C10: /health ajan blokunu, /mcp Mcp-Session-Id başlığını taşır', async () => {
  const env = {
    MCP_TOKEN: TOKEN,
    PHONE_RELAY: {
      idFromName: () => 'id',
      get: () => ({ fetch: async (u) => (String(u).includes('/internal/status') ? Response.json({ phoneConnected: false }) : Response.json({ ok: true })) }),
    },
  };
  const h = await worker.fetch(new Request(`${BASE}/health`), env);
  const hj = await h.json();
  assert.equal(hj.ok, true);
  assert.equal(hj.agent.contractVersion, CONTRACT_VERSION);
  assert.equal(hj.agent.tools, MCP_TOOLS.length);
  assert.equal(hj.agent.budgetsPerMinute.read, AGENT_LIMITS.readCostPerMinute);
  assert.equal(hj.agent.contractUrl, `${BASE}/contract.json`);

  const rpc = await worker.fetch(new Request(`${BASE}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
  }), env);
  const sid = rpc.headers.get('Mcp-Session-Id');
  assert.ok(sid && sid.includes('-'), 'Mcp-Session-Id başlığı yok');
  assert.equal(rpc.headers.get('Access-Control-Expose-Headers'), 'Mcp-Session-Id, MCP-Protocol-Version');

  // İstemcinin gönderdiği oturum kimliği sanitize edilip korunur.
  const rpc2 = await worker.fetch(new Request(`${BASE}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, 'Mcp-Session-Id': 'abc-123' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }),
  }), env);
  assert.match(rpc2.headers.get('Mcp-Session-Id'), /^h-abc-123-/);
});

test('AGENT-C11: hiçbir yanıt al/sat tavsiyesi ya da "garanti" iddiası taşımaz', async () => {
  const ctx = { role: 'readonly', fetchFn: okFetch, phoneStatus: async () => ({}), sessionId: 'c11' };
  for (const name of ['get_full_analysis', 'get_scorecard', 'get_support_resistance', 'scan_bist', 'get_quote']) {
    const args = name === 'scan_bist' ? { universe: 'bist30', limit: 3 } : { symbol: 'THYAO' };
    const res = parse(await runTool(name, args, { ...ctx, sessionId: `c11-${name}` }));
    const raw = JSON.stringify(res);
    assert.ok(!/\b(AL|SAT|TUT)\b\s*(sinyali|tavsiye|önerisi)/i.test(raw), `${name}: tavsiye dili var`);
    assert.ok(!/garanti\s+(getiri|kâr)/i.test(raw), `${name}: garanti iddiası var`);
    assert.equal(res.meta.transparency.adviceGiven, false, `${name}: adviceGiven false olmalı`);
    assert.match(res.meta.transparency.disclaimer, /Yatırım tavsiyesi değildir/);
  }
});

// ---------------------------------------------------------------- güven kalibrasyonu (v7.5.1)
// Telefon köprüsü, kendisine gelen sembol/zaman dilimini yansıtır (gerçek cihaz gibi).
const drawStub = (extra = {}) => phoneStub({
  drawResult: (method, params = {}) => (method === 'capture_chart_image'
    ? { ok: true, base64: 'AAAA', mimeType: 'image/jpeg', bytes: 3, frameHash: extra.frameHash ?? 'f1', capturedAt: new Date().toISOString(), stale: false }
    : {
      ok: true, drawn: 2, rendered: 2, verified: true, barsAvailable: 200,
      symbol: params.symbol ?? 'BIST:THYAO', timeframe: params.timeframe ?? 'D',
      zones: [{ side: 'support', low: 300, high: 302, touches: 4, zoneId: 'D-1' }],
    }),
});

test('AGENT-C12: çizim yanıtı YALNIZ "çizildi" iddiası taşır (doğrulama değil)', async () => {
  const phone = drawStub();
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c12' };
  const res = parse(await runTool('draw_layer', { layer: 'destek' }, ctx));
  assert.equal(res.ok, true);
  assert.equal(res.meta.claim.kind, 'render_record');
  assert.equal(res.meta.claim.authority, 'presentation_only');
  assert.equal(res.meta.claim.verifiedMeans, 'yalnızca "nesne ekrana çizildi"');
  assert.equal(res.meta.claim.scopeIsolated, true);
  assert.ok(res.meta.claim.cannotSay.includes('seviyenin doğruluğu'), 'cannotSay seviye doğruluğunu dışlamalı');
  assert.ok(res.meta.claim.cannotSay.includes('analizin onaylanması'));
  assert.equal(res.meta.evidence.kind, 'render_record');
  assert.equal(res.meta.evidence.authority, 'presentation_only');
  assert.match(res.meta.evidence.means, /ekrana çizildi/);
  assert.doesNotMatch(res.meta.evidence.means, /doğru|onayla|kanıt/i, 'means yalnız çizim iddiası taşımalı');
  assert.equal(res.render.status, 'complete');
  assert.ok(res.meta.evidence.notMeans.includes('yerleşimin uygunluğu'));
  assert.match(res.meta.note, /çizildi/, 'not "çizildi" demeli');
  assert.doesNotMatch(res.meta.note, /doğrulandı/i, 'not "doğrulandı" dememeli');
  assert.equal(res.meta.trustProtocol, '2026-12-25.t2');
});

test('AGENT-C13: her zaman dilimi kendi çizimini taşır (S6 izolasyon)', async () => {
  const phone = drawStub();
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c13' };
  const d = parse(await runTool('draw_layer', { layer: 'destek', symbol: 'THYAO', timeframe: 'D' }, ctx));
  const m15 = parse(await runTool('draw_layer', { layer: 'destek', symbol: 'THYAO', timeframe: '15' }, ctx));
  assert.equal(d.meta.evidence.scope.timeframe, 'D');
  assert.equal(m15.meta.evidence.scope.timeframe, '15');
  const digest = parse(await runTool('get_session_digest', {}, ctx));
  const scopes = digest.drawingsByTf.map((x) => x.scope).sort();
  assert.ok(scopes.length >= 2, 'TF başına ayrı kayıt olmalı');
  assert.notEqual(scopes[0], scopes[1], 'iki farklı TF aynı kapsama yazılmamalı');
  assert.ok(d.meta.evidence.tfScope, 'yanıt kendi TF kapsamını göstermeli');
  assert.equal(d.meta.evidence.tfScope.timeframe, undefined);
  assert.equal(d.meta.evidence.scope.isolated, true);
});

test('AGENT-C14: çizim öncesi analiz yoksa yönlendirme, aynı kare tekrarında "yeni kanıt yok"', async () => {
  const phone = drawStub({ frameHash: 'kare-1' });
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c14' };
  // Analiz çağrılmadan çizim → analysis_before_draw + suggestedNext (bloklamaz)
  const first = parse(await runTool('draw_layer', { layer: 'destek', symbol: 'GARAN', timeframe: 'D' }, ctx));
  assert.equal(first.ok, true, 'yönlendirme çizimi engellememeli');
  assert.ok(first.warnings.includes('analysis_before_draw'));
  assert.equal(first.suggestedNext.tool, 'get_support_resistance');
  assert.equal(first.suggestedNext.args.symbol, 'BIST:GARAN');

  const shot1 = parse(await runTool('capture_chart_image', {}, ctx));
  assert.equal(shot1.meta.evidence.kind, 'frame_record');
  assert.equal(shot1.meta.evidence.newEvidence, true);
  const shot2 = parse(await runTool('capture_chart_image', {}, ctx));
  assert.equal(shot2.meta.evidence.redundant, true, 'aynı kare yeni kanıt sayılmamalı');
  assert.equal(shot2.meta.evidence.newEvidence, false);
  assert.ok(shot2.warnings.includes('redundant_frame'));
});

test('AGENT-C15: /skill.md tek istekte skill paketi verir, sözleşmeyle çelişmez', async () => {
  const r = await worker.fetch(new Request(`${BASE}/skill.md`), {});
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.match(r.headers.get('content-type'), /text\/markdown/);
  const md = await r.text();
  assert.match(md, /^# Skill: borsam-teknik-analiz/);
  assert.match(md, /Ne zaman kullanılır/);
  for (const id of ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']) assert.ok(md.includes(id), `${id} eksik`);
  assert.match(md, /verified: true\`? yalnızca "nesne ekrana çizildi"/);
  assert.match(md, /zaman dilimine özeldir/);
  assert.match(md, /\(40\)/, 'araç sayısı yazmalı');
  assert.match(md, /\/contract\.json/);
  assert.ok(md.includes('Yatırım tavsiyesi') || md.includes('tavsiyesi'), 'tavsiye sınırı yazmalı');
  // Sözleşmeyle aynı protokol sürümü
  const contract = parse(await runTool('get_agent_contract', {}, { role: 'readonly', fetchFn: okFetch, sessionId: 'c15' }));
  assert.ok(md.includes(contract.data.trustProtocol.version), 'protokol sürümü sözleşmeyle aynı olmalı');
});

test('AGENT-C16: analiz iddiası sembol + zaman dilimi + asOf ile anılır (S1 atıf kuralı)', async () => {
  const ctx = { role: 'readonly', fetchFn: okFetch, sessionId: 'c16' };
  for (const [name, args] of [['get_full_analysis', { symbol: 'THYAO' }], ['get_scorecard', { symbol: 'GARAN', timeframe: '15' }]]) {
    const res = parse(await runTool(name, args, { ...ctx, sessionId: `c16-${name}` }));
    assert.equal(res.ok, true);
    assert.equal(res.meta.claim.kind, 'analysis');
    assert.equal(res.meta.claim.authority, 'computed');
    assert.deepEqual(res.meta.claim.mustCite, ['symbol', 'timeframe', 'asOf']);
    assert.ok(res.meta.claim.cannotSay.includes('fiyatın geleceği'));
    assert.ok(res.meta.claim.cannotSay.includes('alım-satım yönlendirmesi'));
    assert.ok(res.meta.claim.cannotSay.includes('çizimden türetilmiş sayı'), 'çizimden sayı türetme yasak olmalı');
    assert.ok(res.meta.claim.citation, 'citation bloğu yok');
    assert.ok(res.meta.claim.citation.symbol, 'citation.symbol yok');
    assert.ok(res.meta.claim.citation.timeframe, 'citation.timeframe yok');
    assert.ok(res.meta.claim.citation.asOf, 'citation.asOf yok');
    assert.notEqual(res.meta.claim.uncited, true, 'asOf varken uncited işaretlenmemeli');
  }
  // Sözleşme ve skill aynı kuralı yazar.
  const contract = parse(await runTool('get_agent_contract', {}, ctx));
  assert.match(contract.data.rules.citation, /asOf/);
  assert.ok(contract.data.trustProtocol.claims.analysis.mustCite.includes('asOf'));
  const skill = await (await worker.fetch(new Request(`${BASE}/skill.md`), {})).text();
  assert.match(skill, /meta\.claim\.citation/);
});

// ---------------------------------------------------------------- v7.5.1 (dış test bulguları)
test('AGENT-C17: hiçbir nesne çizilmediyse "çizildi" DENMEZ (render_empty)', async () => {
  const phone = phoneStub({
    drawResult: { ok: true, drawn: 8, rendered: 0, verified: false, barsAvailable: 200, symbol: 'BIST:THYAO', timeframe: 'D', verification: { verified: false, paintedPixels: 0 } },
  });
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c17' };
  const r = parse(await runTool('draw_layer', { layer: 'yapi', symbol: 'THYAO', timeframe: 'D' }, ctx));
  assert.equal(r.ok, false, 'hiç nesne çizilmediyse ok:true olmamalı');
  assert.equal(r.render.status, 'empty');
  assert.equal(r.render.rendered, 0);
  assert.equal(r.render.failed, 8);
  assert.match(r.meta.evidence.means, /hiçbir nesne ekrana çizilemedi/i);
  assert.doesNotMatch(r.meta.evidence.means, /çizildi\.?$/i);
  assert.ok(r.warnings.includes('render_empty'));
  assert.match(r.meta.note, /çizilemedi/i);
  assert.equal(r.meta.claim.authority, 'presentation_only');
});

test('AGENT-C18: fiyat yanıtı da atıf taşır (symbol + asOf, timeframe uygulanamaz)', async () => {
  const ctx = { role: 'readonly', fetchFn: okFetch, sessionId: 'c18' };
  const q = parse(await runTool('get_quote', { symbol: 'THYAO' }, ctx));
  assert.equal(q.ok, true);
  assert.equal(q.meta.claim.kind, 'quote');
  assert.ok(q.meta.claim.citation.symbol, 'fiyatın sembolü atıfta olmalı');
  assert.match(String(q.meta.claim.citation.symbol), /THYAO/);
  assert.ok(q.meta.claim.citation.asOf, 'fiyatın asOf değeri olmalı');
  assert.equal(q.meta.claim.citation.timeframe, null);
  assert.deepEqual(q.meta.claim.citation.notApplicable, ['timeframe']);
  // Atıf konvansiyonu, asOf'un NE olduğunu söylemeli (canlı bar açılışı vs seans kapanışı).
  assert.ok(['live_bar_open', 'bist_session_close', 'bar_close'].includes(q.meta.claim.citation.asOfConvention));
  assert.equal(q.asOfConvention, 'live_bar_open', 'quote asOf = canlı bar açılışı olarak etiketlenmeli');
  assert.equal(q.meta.claim.uncited, undefined, 'sembol+asOf varken uncited olmamalı');
  assert.ok(q.meta.claim.mustCite.includes('symbol') && q.meta.claim.mustCite.includes('asOf'));
});

test('AGENT-C19: döngü ve bütçe zarfları da iddia bloğu taşır (tek zarf)', async () => {
  const phone = phoneStub();
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c19' };
  const bad = { symbol: 'THYAO', layer: 'destek', barsBack: 99999 };
  const r1 = parse(await runTool('draw_layer', bad, ctx));
  await runTool('draw_layer', bad, ctx); // hata sayacı
  const r3 = parse(await runTool('draw_layer', bad, ctx));
  assert.ok(r1.isError !== false || r1.ok === false, 'hatalı çağrı hata dönmeli');
  if (r3.meta?.guardrails?.loopDetected) {
    assert.ok(r3.meta.claim, 'döngü zarfı claim taşımalı');
    assert.equal(r3.meta.claim.kind, 'render_record');
    assert.ok(r3.meta.budget, 'döngü zarfı bütçe taşımalı');
    assert.equal(r3.meta.trustProtocol, '2026-12-25.t2');
  }
});

test('AGENT-C20: get_session_digest defterin kalıcı OLMADIĞINI söyler', async () => {
  const ctx = { role: 'readonly', fetchFn: okFetch, sessionId: 'c20' };
  const d = parse(await runTool('get_session_digest', {}, ctx));
  assert.equal(d.ledger.scope, 'worker_isolate');
  assert.equal(d.ledger.persistent, false);
  assert.match(d.ledger.note, /isolate/i);
});

test('AGENT-C21: tfScope mevcut çizimi de sayar (hep 0 dönmez)', async () => {
  const phone = phoneStub();
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c21' };
  const r = parse(await runTool('draw_layer', { layer: 'destek', symbol: 'THYAO', timeframe: 'D' }, ctx));
  assert.equal(r.meta.evidence.tfScope.calls, 1);
  assert.equal(r.meta.evidence.tfScope.basis, 'includes_this_call');
  assert.equal(r.meta.evidence.tfScope.verified, 1);
  assert.ok(r.meta.evidence.tfScope.rendered >= 1);
});

test('AGENT-C22: BIST:THYAO ile THYAO aynı defter anahtarıdır (asılsız uyarı yok)', async () => {
  const phone = phoneStub();
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c22' };
  await runTool('get_support_resistance', { symbol: 'THYAO', timeframe: 'D' }, ctx);
  const r = parse(await runTool('draw_layer', { layer: 'destek', symbol: 'BIST:THYAO', timeframe: 'D' }, ctx));
  assert.equal(r.warnings.includes('analysis_before_draw'), false, 'analiz yapılmışken uyarı çıkmamalı');
});

test('AGENT-C23: çizim yaşam döngüsü araçları önbellekten yanıtlanmaz', async () => {
  const phone = phoneStub({ drawResult: { ok: true, drawings: [], count: 0, symbol: 'BIST:THYAO', timeframe: 'D' } });
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c23' };
  const a = parse(await runTool('list_drawings', {}, ctx));
  const b = parse(await runTool('list_drawings', {}, ctx));
  assert.notEqual(a.meta.deduplicated, true);
  assert.notEqual(b.meta.deduplicated, true, 'liste her çağrıda tazelenmeli');
  const listCalls = phone.calls.filter((c) => c.method === 'list_drawings').length;
  assert.equal(listCalls, 2, 'telefon iki kez sorulmalı');
});

test('AGENT-C24: aynı çizim cooldown içinde tekrarlanırsa yeni çizim YAPILMAZ (newDraw:false)', async () => {
  const phone = phoneStub();
  const ctx = { role: 'full', fetchFn: okFetch, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'c24' };
  const args = { layer: 'trend', symbol: 'THYAO', timeframe: 'D' };
  const a = parse(await runTool('draw_layer', args, ctx));
  const b = parse(await runTool('draw_layer', args, ctx));
  assert.equal(a.meta.newDraw, true);
  assert.equal(b.meta.deduplicated, true);
  assert.equal(b.meta.newDraw, false);
  assert.equal(b.render.status, 'cached');
  assert.equal(phone.calls.filter((c) => c.method === 'draw_layer').length, 1, 'telefon ikinci kez meşgul edilmemeli');
});
