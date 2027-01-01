// 2027-01-01 kapsamlı denetimi — Worker ajan defteri ve iddia sınıfları.
// Kilitlenen bulgular:
//   W1  bütçe "kayan pencere" iddiasını gerçekten uygular (sınırda 2× harcama yok)
//   W2  defter zaman-dilimi anahtarı tek kaynaktan gelir (1h ≡ 60, 1 ≢ 1h) → S6 izolasyonu
//   W3  her aracın bilinçli bir iddia sınıfı vardır; yeni araç sessizce 'meta'ya düşmez
//   W7  dedupe önbelleğinin bayt tavanı ve TTL'i vardır (Worker isolate belleği)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_LIMITS, CLAIM_CLASSES, budgetSnapshot, claimClassOf, claimPolicyFor,
  planToolCall, rememberResult, resultBytes, resetAgentSessions, sessionDigest, timeframeKey,
} from '../src/lib/agent.js';
import { normalizeTimeframe } from '../shared/approval-contract.js';
import { MCP_TOOLS, runTool } from '../src/mcp.js';

// ---------------------------------------------------------------- yardımcılar
function yahooJson(n = 240, base = 200, tfSec = 86_400) {
  const now = Math.floor(Date.now() / 1000);
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    ts.push(now - (n - i) * tfSec);
    const cl = +(base + i * 0.4 + Math.sin(i / 5) * 3).toFixed(2);
    o.push(+(cl - 0.5).toFixed(2)); h.push(+(cl + 2).toFixed(2));
    l.push(+(cl - 2).toFixed(2)); c.push(cl); v.push(250_000 + (i % 4) * 40_000);
  }
  return {
    chart: {
      result: [{
        meta: { currency: 'TRY', regularMarketPrice: c[n - 1], previousClose: c[n - 2] },
        timestamp: ts,
        indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] },
      }],
      error: null,
    },
  };
}
const fetchFn = async () => Response.json(yahooJson());
const parse = (res) => JSON.parse(res.content.find((c) => c?.type === 'text').text);

/** Telefon köprüsü sahtesi: çizim ve kare yanıtlarını verilen alanlarla döndürür. */
function phoneStub(drawResult = {}, status = {}) {
  const calls = [];
  return {
    calls,
    phoneCall: async (method, params = {}) => {
      calls.push({ method, params });
      if (method === 'capture_chart_image') {
        return {
          ok: true, base64: 'AAAA', mimeType: 'image/jpeg', bytes: 3,
          frameHash: drawResult.frameHash ?? 'frame-1',
          capturedAt: new Date().toISOString(), stale: false,
          symbol: 'BIST:THYAO', timeframe: '1h',
        };
      }
      return {
        ok: true, drawn: 2, rendered: 2, verified: true, barsAvailable: 200,
        symbol: 'BIST:THYAO', timeframe: '1h', ...drawResult,
      };
    },
    phoneStatus: async () => ({
      phoneConnected: true, phoneForeground: true, permissions: 'full',
      activeAsset: { symbol: 'BIST:THYAO' }, activeTf: '60', barsAvailable: 200, ...status,
    }),
  };
}

// ---------------------------------------------------------------- W1: kayan bütçe
test('DENETİM-W1: dakikalık bütçe gerçekten kayan penceredir — sınır etrafında iki katı harcama yapılamaz', () => {
  resetAgentSessions();
  const K = 'w1-sliding';
  const drain = (now, prefix) => {
    let n = 0;
    for (let i = 0; i < 400; i += 1) {
      const plan = planToolCall({ sessionKey: K, tool: 'get_quote', args: { symbol: `${prefix}${i}` }, now });
      if (plan.action === 'proceed') n += 1;
    }
    return n;
  };
  const t0 = 1_000_000;
  const firstWindow = drain(t0, 'a');
  assert.equal(firstWindow, AGENT_LIMITS.readCostPerMinute / 2, 'ilk pencere tam limiti harcar (get_quote = 2 birim)');

  // Sabit pencerede burada sayaç sıfırlanıp yine 90 çağrı izin verirdi (2× limit).
  const justAfterEdge = drain(t0 + AGENT_LIMITS.windowMs + 1_000, 'b');
  assert.ok(justAfterEdge <= 2, `pencere sınırından hemen sonra devreden pay engellemeliydi, izin verilen: ${justAfterEdge}`);

  // Zarf dürüstlüğü: devreden pay görünür.
  const snap = budgetSnapshot(K, t0 + AGENT_LIMITS.windowMs + 1_000);
  assert.equal(snap.model, 'sliding');
  assert.equal(snap.windowMs, AGENT_LIMITS.windowMs);
  assert.ok(snap.carriedUsed.read > 0, 'carriedUsed devreden payı göstermeli');

  // Bir dakika sessiz kalınca bütçe geri gelir (kaynak cezalandırması değil, gecikme).
  const later = drain(t0 + AGENT_LIMITS.windowMs * 3, 'c');
  assert.ok(later >= firstWindow - 2, `sessiz dakikadan sonra bütçe çözülmeli, izin verilen: ${later}`);
});

// ---------------------------------------------------------------- W2: TF anahtarı
test('DENETİM-W2: defter TF anahtarı shared normalizeTimeframe ile birebir aynıdır', () => {
  const samples = ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M',
    '15m', '30m', '1h', '2h', '4h', '1sa', '4sa', '15dk', '1d', '1D', 'G', '1g', '1w', '1M'];
  for (const tf of samples) {
    assert.equal(timeframeKey(tf), normalizeTimeframe(tf), `timeframeKey(${tf}) shared sözleşmeden sapmamalı`);
  }
});

test('DENETİM-W2: 1 dakikalık dilim ile 1 saat aynı defter anahtarına düşmez', () => {
  assert.equal(timeframeKey('1h'), '60');
  assert.equal(timeframeKey('1sa'), '60');
  assert.equal(timeframeKey('4h'), '240');
  assert.notEqual(timeframeKey('1'), timeframeKey('1h'), 'W2: 1dk ve 1s çarpışıyordu (S6 izolasyonu kırılıyordu)');
  assert.notEqual(timeframeKey('60'), timeframeKey('15'), 'aynı dakikalar farklı kalır');
  assert.equal(timeframeKey(''), '', 'belirtilmemiş TF kendi anahtarını korur');
});

test('DENETİM-W2: telefon "1h" bildirince analiz kaydı aynı kapsama yazılır (yanlış analysis_before_draw yok)', async () => {
  resetAgentSessions();
  const phone = phoneStub();
  const ctx = {
    role: 'full', fetchFn, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'w2-draw',
  };
  // 60 dakikalık dilimde analiz yapılıyor (kanonik anahtar THYAO|60).
  const analysis = parse(await runTool('get_candles', { symbol: 'THYAO', timeframe: '60', limit: 40 }, ctx));
  assert.equal(analysis.ok, true, JSON.stringify(analysis).slice(0, 200));

  // Telefon bu dilimi kısa yazımla ("1h") bildiriyor: S6 anahtarı yine 60 olmalı.
  const draw = parse(await runTool('draw_layer', { layer: 'temiz' }, ctx));
  assert.equal(draw.meta.evidence.tfScope.scope, 'THYAO|60', `tfScope anahtarı: ${draw.meta.evidence.tfScope.scope}`);
  assert.ok(!draw.warnings.includes('analysis_before_draw'),
    'aynı kapsama analiz yapılmıştı; danışma uyarısı yanlış üretilmemeli');
});

test('DENETİM-W2: başka zaman dilimindeki analiz çizim için kanıt sayılmaz (S6 danışması korunur)', async () => {
  resetAgentSessions();
  const phone = phoneStub();
  const ctx = {
    role: 'full', fetchFn, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'w2-other',
  };
  await runTool('get_candles', { symbol: 'THYAO', timeframe: '15', limit: 40 }, ctx);
  const draw = parse(await runTool('draw_layer', { layer: 'temiz' }, ctx));
  assert.equal(draw.meta.evidence.tfScope.scope, 'THYAO|60');
  assert.ok(draw.warnings.includes('analysis_before_draw'), '15dk analizi 60dk çiziminin kanıtı değildir');
});

test('DENETİM-W2/S3: kare tekrarı TF takma adıyla gelirse de redundant sayılır', async () => {
  resetAgentSessions();
  const phone = phoneStub({ frameHash: 'same-frame' });
  const ctx = {
    role: 'full', fetchFn, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'w2-frame',
  };
  const first = parse(await runTool('capture_chart_image', {}, ctx));
  assert.equal(first.evidence.redundant, false, 'ilk kare yeni kanıttır');
  // İkinci çağrı farklı bir TF yazımıyla aynı kareyi veriyor: yine redundant olmalı.
  phone.calls.length = 0;
  const second = parse(await runTool('capture_chart_image', {}, { ...ctx, phoneCall: async () => ({ ...first.data, base64: 'AAAA' }) }));
  assert.equal(second.evidence.redundant, true, `redundant beklenirdi: ${JSON.stringify(second.evidence).slice(0, 200)}`);
  assert.equal(second.evidence.newEvidence, false);
});

// ---------------------------------------------------------------- W3: iddia sınıfları
test('DENETİM-W3: her araç bilinçli bir iddia sınıfına sahiptir, hiçbiri "unclassified" kalmaz', () => {
  const declared = new Set(Object.values(CLAIM_CLASSES).flat());
  const unclassified = [];
  for (const tool of MCP_TOOLS) {
    const kind = claimClassOf(tool.name);
    if (kind === 'unclassified' || !declared.has(tool.name)) unclassified.push(tool.name);
  }
  assert.deepEqual(unclassified, [], `iddia sınıfı tanımsız araçlar: ${unclassified.join(', ')}`);
  assert.equal(MCP_TOOLS.length, 40, 'araç sayısı (sözleşme: 40)');
});

test('DENETİM-W3: tarama "dataset" sınıfıdır ve universe + timeframe + scannedAt ile anılır', async () => {
  resetAgentSessions();
  const res = parse(await runTool('scan_bist', { universe: 'bist30', limit: 2 }, {
    role: 'readonly', fetchFn, phoneStatus: async () => ({}), sessionId: 'w3-scan',
  }));
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 200));
  assert.equal(res.meta.claim.kind, 'dataset');
  assert.equal(res.meta.claim.citation.universe, 'bist30');
  assert.ok(res.meta.claim.citation.timeframe, 'tarama dilimi atıfta olmalı');
  assert.ok(res.meta.claim.citation.scannedAt, 'tarama damgası atıfta olmalı');
  assert.equal(res.meta.claim.citation.rowAsOf, 'asOf', 'her satır kendi asOf’ını taşır');
  assert.ok(!res.meta.claim.uncited, `atıf tam olmalı: ${JSON.stringify(res.meta.claim).slice(0, 240)}`);
  // Skor/fiyat üreten bir araç artık "skor diyemem" çelişkisi taşımıyor.
  assert.ok(res.meta.claim.canSay.some((s) => /skor/.test(s)), 'skor kelimesi canSay içinde olmalı');
});

test('DENETİM-W3: çizim yaşam döngüsü komutları "mutation_record" taşır ve analiz iddiası üretemez', async () => {
  resetAgentSessions();
  const phone = phoneStub();
  const ctx = {
    role: 'full', fetchFn, phoneCall: phone.phoneCall, phoneStatus: phone.phoneStatus, sessionId: 'w3-mut',
  };
  const cleared = parse(await runTool('clear_drawings', {}, ctx));
  assert.equal(cleared.meta.claim.kind, 'mutation_record');
  assert.deepEqual(
    ['seviyenin doğruluğu', 'analizin onaylanması'].filter((c) => !cleared.meta.claim.cannotSay.includes(c)),
    [], 'silme kaydı seviye/onay iddiası taşıyamaz',
  );
  assert.equal(cleared.meta.claim.scope.timeframe, '1h', 'kayıt TF kapsamıyla anılır');
  assert.ok(!cleared.meta.claim.canSay.some((s) => /seviye/.test(s)), 'canSay seviye iddiası içermez');

  // Sınıflar statik olarak da tutarlı: sunum araçları çizim, gezinme mutation.
  assert.equal(claimPolicyFor('draw_layer').kind, 'render_record');
  assert.equal(claimPolicyFor('capture_chart_image').kind, 'frame_record');
  assert.equal(claimPolicyFor('open_asset').kind, 'mutation_record');
  assert.equal(claimPolicyFor('get_full_analysis').kind, 'analysis');
  assert.equal(claimPolicyFor('get_pine_output').kind, 'series');
});

test('DENETİM-W3: Pine çıktısı "series" sınıfıdır — bulut analiz hükmü yerine geçmez', async () => {
  resetAgentSessions();
  const ctx = {
    role: 'full', sessionId: 'w3-pine',
    phoneCall: async () => ({ ok: true, symbol: 'BIST:THYAO', timeframe: '60', plots: { close: 132.4 }, bars: 220 }),
    phoneStatus: async () => ({ phoneConnected: true, phoneForeground: true, permissions: 'full' }),
    fetchFn,
  };
  const res = parse(await runTool('get_pine_output', { scriptId: 'sc_1' }, ctx));
  assert.equal(res.ok, true, JSON.stringify(res).slice(0, 200));
  assert.equal(res.meta.claim.kind, 'series');
  assert.equal(res.meta.claim.citation.symbol, 'BIST:THYAO');
  assert.ok(res.meta.claim.note, 'seri için uyarı notu taşınır');
  assert.ok(res.meta.claim.cannotSay.includes('seviyenin doğruluğu'));
});

// ---------------------------------------------------------------- W7: önbellek sınırları
test('DENETİM-W7: devasa yanıt önbelleğe alınmaz, TTL dolan kayıt budanır', () => {
  resetAgentSessions();
  const K = 'w7-cache';
  const small = { content: [{ type: 'text', text: '{"ok":true,"data":{"candles":[]}}' }] };
  const huge = { content: [{ type: 'text', text: 'x'.repeat(AGENT_LIMITS.maxCachedBytesPerResult + 16) }] };

  assert.equal(resultBytes(small) > 0, true);
  assert.equal(rememberResult({ sessionKey: K, tool: 'get_candles', args: { symbol: 'A' }, result: small, at: 1_000 }), true);
  assert.equal(rememberResult({ sessionKey: K, tool: 'get_candles', args: { symbol: 'B' }, result: huge, at: 1_000 }), false,
    'bayt tavanını aşan zarf önbelleğe alınmamalı');

  // TTL sonrası yeni bir yazım, eskisini düşürür.
  const at = 1_000 + AGENT_LIMITS.cacheTtlMs + 1;
  assert.equal(rememberResult({ sessionKey: K, tool: 'get_candles', args: { symbol: 'C' }, result: small, at }), true);
  const digest = sessionDigest(K, { now: at });
  assert.equal(digest.cache.entries, 1, `TTL dolan kayıt bütçe yememeli: ${JSON.stringify(digest.cache)}`);
  assert.equal(digest.cache.skippedOversized, 1);
  assert.ok(digest.cache.pruned >= 1);
  assert.equal(digest.cache.ttlMs, AGENT_LIMITS.cacheTtlMs);
  assert.ok(digest.suggestions.some((s) => /çok büyük/i.test(s)), 'devasa zarf ajana söylenmeli');
});

test('DENETİM-W7: adet tavanı aşılmaya devam ederse en eski kayıt düşer', () => {
  resetAgentSessions();
  const K = 'w7-cap';
  const limits = { ...AGENT_LIMITS, maxCachedResults: 3 };
  for (let i = 0; i < 6; i += 1) {
    rememberResult({
      sessionKey: K, tool: 'get_quote', args: { symbol: `S${i}` },
      result: { content: [{ type: 'text', text: '{}' }] }, at: 1_000 + i, limits,
    });
  }
  const d = sessionDigest(K, { now: 1_005, limits });
  assert.equal(d.cache.entries, 3, 'adet tavanı korunur');
  assert.ok(d.cache.pruned >= 3);
});
