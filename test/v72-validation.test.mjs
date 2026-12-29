// Borsam v7.2.0 2. Tur Dış Doğrulama (P0–P3) + Denetim Regresyon Testleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { MCP_TOOLS, runTool, handleMcpJsonRpc } from '../src/mcp.js';
import { PhoneRelay } from '../src/relay-do.js';
import { APP_VERSION, WORKER_VERSION, APP_BUILD, SCHEMA_VERSION } from '../src/lib/version.js';
import { computeFreshness, bistStatus } from '../src/lib/market-status.js';
import { barCloseAt } from '../src/market.js';
import { closedBars, cleanTail, zoneSet } from '../borsam/src/analysis.js';
import { normalizeSketch } from '../borsam/src/draw.js';

const TOKEN = 'v72-full-token';
const RO = 'v72-ro-token';
const BASE = 'https://borsam-mcp.workers.dev';

/** Sabit tarih (Salı 15:00 TRT = BIST AÇIK) ve 60m / 15m / D mumları üretebilen test verisi. */
function makeSyntheticYahoo({ tf = 'D', n = 220, nowMs = null } = {}) {
  const nowSec = nowMs != null ? Math.floor(nowMs / 1000) : Math.floor(Date.now() / 1000);
  const stepSec = tf === '15' ? 900 : tf === '60' ? 3600 : 86400;
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    const cl = +(300 + Math.sin(i / 5) * 10 + Math.cos(i / 19) * 4 + i * 0.08).toFixed(2);
    ts.push(nowSec - (n - i) * stepSec);
    o.push(+(cl - 0.8).toFixed(2));
    h.push(+(cl + 2.5).toFixed(2));
    l.push(+(cl - 2.3).toFixed(2));
    c.push(cl);
    v.push(150_000 + (i % 5) * 25_000);
  }
  return {
    chart: {
      result: [{
        meta: { currency: 'TRY' },
        timestamp: ts,
        indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] },
      }],
      error: null,
    },
  };
}

function buildBarsFromYahoo(json, tf = 'D') {
  const r = json.chart.result[0], q = r.indicators.quote[0];
  return r.timestamp.map((s, i) => {
    const time = s * 1000;
    return { time, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] };
  });
}

function makeEnv({ phoneCall = null, statusObj = null, fetchFn = null } = {}) {
  const yahooByTf = (path) => {
    const m = String(path).match(/interval=(1m|5m|15m|30m|60m|1d|1wk|1mo)/);
    const iv = m?.[1] ?? '1d';
    const tf = iv === '15m' ? '15' : iv === '60m' ? '60' : 'D';
    return makeSyntheticYahoo({ tf, n: tf === '15' ? 80 : 220 });
  };
  const defaultFetch = fetchFn ?? (async (p) => yahooByTf(p));
  let activeSym = 'BIST:THYAO';
  let activeTf = '15';
  const defaultPhoneCall = phoneCall ?? (async (method, params = {}) => {
    if (method === 'open_asset') {
      activeSym = params.symbol || activeSym;
      if (params.timeframe) activeTf = params.timeframe;
      const y = makeSyntheticYahoo({ tf: activeTf, n: activeTf === '15' ? 80 : 220 });
      return { ok: true, symbol: activeSym, timeframe: activeTf, timeframeApplied: true, barsAvailable: y.chart.result[0].timestamp.length, warnings: [] };
    }
    if (method === 'draw_layer') {
      if (params.symbol) activeSym = params.symbol;
      if (params.timeframe) activeTf = params.timeframe;
      const y = yahooByTf(`?interval=${activeTf === '15' ? '15m' : activeTf === '60' ? '60m' : '1d'}`);
      const raw = buildBarsFromYahoo(y, activeTf);
      const isBist = !String(activeSym).includes(':') || String(activeSym).startsWith('BIST:');
      const clean = cleanTail(closedBars(raw, activeTf, Date.now(), isBist)).bars;
      if (params.layer === 'destek') {
        const zones = Array.isArray(params.sharedZones) ? params.sharedZones : zoneSet(clean, params).zones;
        return {
          ok: zones.length > 0, verified: zones.length > 0, phoneRenderConfirmed: zones.length > 0,
          verification: { verified: zones.length > 0, objectsCreated: zones.length * 2, objectsPainted: zones.length * 2, paintedPixels: zones.length * 120, sameFrame: true },
          symbol: activeSym, timeframe: activeTf, barsAvailable: raw.length,
          drawn: zones.length * 2, rendered: zones.length * 2, zones, warnings: [],
        };
      }
      return {
        ok: true, verified: true, phoneRenderConfirmed: true,
        verification: { verified: true, objectsCreated: 2, objectsPainted: 2, paintedPixels: 180, sameFrame: true },
        symbol: activeSym, timeframe: activeTf, barsAvailable: raw.length,
        drawn: 2, rendered: 2, warnings: [],
      };
    }
    if (method === 'draw_custom_sketch') {
      const y = yahooByTf(`?interval=${activeTf === '15' ? '15m' : activeTf === '60' ? '60m' : '1d'}`);
      const raw = buildBarsFromYahoo(y, activeTf);
      const norm = normalizeSketch(params.items, params.points, raw, params);
      const cnt = norm.items.length;
      return {
        ok: cnt > 0, verified: cnt > 0, phoneRenderConfirmed: cnt > 0,
        verification: { verified: cnt > 0, objectsCreated: cnt, objectsPainted: cnt, paintedPixels: cnt * 90, sameFrame: true },
        symbol: activeSym, timeframe: activeTf, barsAvailable: raw.length,
        drawn: cnt, rendered: cnt, objects: norm.items, warnings: [],
      };
    }
    if (method === 'get_phone_status') {
      return {
        ok: true, connected: true, foreground: true,
        appVersion: APP_VERSION, build: APP_BUILD, schemaVersion: SCHEMA_VERSION,
        symbol: activeSym, timeframe: activeTf, barsAvailable: activeTf === '15' ? 80 : 220,
        rttMs: 42, clockSkewMs: 5,
      };
    }
    return { ok: true, verified: true, phoneRenderConfirmed: true, symbol: activeSym, timeframe: activeTf, drawn: 0, rendered: 0, warnings: [] };
  });

  const stub = {
    async fetch(u, init) {
      const url = String(u);
      if (url.includes('/internal/status')) {
        return Response.json(statusObj ?? {
          phoneConnected: true, phoneForeground: true, permissions: 'full',
          activeAsset: { symbol: activeSym, timeframe: activeTf, barsAvailable: activeTf === '15' ? 80 : 220 },
          appVersion: APP_VERSION, build: APP_BUILD, schemaVersion: SCHEMA_VERSION, lastRttMs: 42, lastClockSkewMs: 5,
        });
      }
      if (url.includes('/internal/call')) {
        const body = JSON.parse(init.body);
        return Response.json({ ok: true, result: await defaultPhoneCall(body.method, body.params ?? {}) });
      }
      return Response.json({ ok: true });
    },
  };
  return {
    MCP_TOKEN: TOKEN, READONLY_TOKEN: RO, FETCH_FN: defaultFetch,
    PHONE_RELAY: { idFromName: () => 'id1', get: () => stub },
  };
}

const callTool = async (env, name, args = {}) => {
  const res = await runTool(name, args, {
    role: 'full',
    fetchFn: env.FETCH_FN,
    phoneStatus: async () => {
      const r = await env.PHONE_RELAY.get().fetch('https://relay.internal/internal/status');
      return r.json();
    },
    phoneCall: async (method, params) => {
      const r = await env.PHONE_RELAY.get().fetch('https://relay.internal/internal/call', {
        method: 'POST', body: JSON.stringify({ method, params }),
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error);
      return j.result;
    },
  });
  const text = res.content.find((x) => x.type === 'text')?.text ?? '{}';
  return { isError: Boolean(res.isError), body: JSON.parse(text), content: res.content };
};

test('P0: phoneRenderConfirmed YALNIZCA verified:true iken true olur (verified:false asla onaylanmaz)', async () => {
  const envFalse = makeEnv({
    phoneCall: async () => ({
      ok: true, drawn: 2, rendered: 2, verified: false, phoneRenderConfirmed: false,
      verification: { verified: false, paintedPixels: 0, sameFrame: true },
      failures: [{ index: 0, kind: 'arrow', reason: 'not_visible_in_viewport', field: 'viewport' }],
      warnings: [],
    }),
  });
  // v7.3.0: ok = rendered>0 → kısmi başarı HATA DEĞİL; ama phoneRenderConfirmed asla true olmaz.
  const rFalse = await callTool(envFalse, 'draw_custom_sketch', {
    items: [{ kind: 'arrow', points: [{ bar: 20, price: 305 }, { bar: 40, price: 315 }] }],
  });
  assert.equal(rFalse.isError, false);
  assert.equal(rFalse.body.ok, true);
  assert.equal(rFalse.body.verified, false);
  assert.equal(rFalse.body.phoneRenderConfirmed, false);
  assert.equal(rFalse.body.meta.phoneRenderConfirmed, false);
  // v7.5.1: 2/2 nesne ekranda ama tek tek doğrulanmadı → dürüst ifade "doğrulanmadı" der.
  assert.equal(rFalse.body.render.status, 'rendered');
  assert.match(String(rFalse.body.meta.note), /tek tek görünürlük doğrulanmadı/);
  assert.equal(rFalse.body.meta.newDraw, true);

  // Hiç nesne çizilmediyse (rendered = 0) hata zarfı döner.
  const envZero = makeEnv({
    phoneCall: async () => ({
      ok: false, drawn: 0, rendered: 0, verified: false, phoneRenderConfirmed: false,
      verification: { verified: false, paintedPixels: 0, sameFrame: true },
      failures: [{ index: 0, kind: 'arrow', reason: 'not_visible_in_viewport', field: 'viewport' }],
      warnings: [],
    }),
  });
  const rZero = await callTool(envZero, 'draw_custom_sketch', {
    items: [{ kind: 'arrow', points: [{ bar: 20, price: 305 }, { bar: 40, price: 315 }] }],
  });
  assert.equal(rZero.isError, true);
  assert.equal(rZero.body.ok, false);
  assert.equal(rZero.body.phoneRenderConfirmed, false);
  assert.equal(rZero.body.error, 'render_failed');

  const envTrue = makeEnv({
    phoneCall: async () => ({
      ok: true, drawn: 1, rendered: 1, verified: true, phoneRenderConfirmed: true,
      verification: { verified: true, paintedPixels: 144, sameFrame: true },
      objects: [{ id: 'd1', kind: 'arrow', inViewport: true, paintedPixels: 144, verified: true }],
      warnings: [],
    }),
  });
  const rTrue = await callTool(envTrue, 'draw_custom_sketch', {
    items: [{ kind: 'arrow', points: [{ bar: 20, price: 305 }, { bar: 50, price: 315 }] }],
  });
  assert.equal(rTrue.isError, false);
  assert.equal(rTrue.body.ok, true);
  assert.equal(rTrue.body.verified, true);
  assert.equal(rTrue.body.phoneRenderConfirmed, true);
  assert.equal(rTrue.body.meta.phoneRenderConfirmed, true);
  assert.equal(rTrue.body.verification.paintedPixels, 144);
});

test('P1 (B1): get_full_analysis, get_support_resistance ve draw_layer("destek") farklı timeframe\'lerde 0,01 TL / 0 temas farkıyla birebir aynı', async () => {
  const env = makeEnv();
  const full = await callTool(env, 'get_full_analysis', { symbol: 'THYAO', timeframe: '60' });
  const sr = await callTool(env, 'get_support_resistance', { symbol: 'THYAO', timeframe: '60' });
  // Telefon şu an 15 dk açıkken 60 dk isteniyor!
  const drawn = await callTool(env, 'draw_layer', { layer: 'destek', symbol: 'THYAO', timeframe: '60' });
  assert.equal(full.isError, false);
  assert.equal(sr.isError, false);
  assert.equal(drawn.isError, false);
  assert.equal(drawn.body.verified, true);
  assert.equal(drawn.body.phoneRenderConfirmed, true);
  assert.equal(drawn.body.timeframe, '60');
  assert.ok(Array.isArray(drawn.body.data.zones) && drawn.body.data.zones.length > 0);
  assert.deepEqual(
    drawn.body.data.zones.map(({ side, low, high, touches, zoneId }) => ({ side, low, high, touches, zoneId })),
    full.body.data.supportResistance.map(({ side, low, high, touches, zoneId }) => ({ side, low, high, touches, zoneId })),
  );
  assert.deepEqual(
    sr.body.data.zones.map(({ side, low, high, touches, zoneId }) => ({ side, low, high, touches, zoneId })),
    full.body.data.zones.map(({ side, low, high, touches, zoneId }) => ({ side, low, high, touches, zoneId })),
  );
});

test('P1 (plan): yetersiz veride render_failed yerine temiz no_pattern; yeterli veride doğrulanmış yönlü plan', async () => {
  // 1) < 60 mum -> render_failed DEĞİL temiz no_pattern
  const shortYahoo = () => makeSyntheticYahoo({ tf: 'D', n: 30 });
  const envShort = makeEnv({ fetchFn: async () => shortYahoo() });
  const rShort = await callTool(envShort, 'draw_layer', { layer: 'plan', symbol: 'THYAO', timeframe: 'D' });
  assert.equal(rShort.isError, false);
  assert.equal(rShort.body.ok, true);
  assert.equal(rShort.body.reason, 'no_pattern');
  assert.equal(rShort.body.error, null);
  assert.equal(rShort.body.phoneRenderConfirmed, false);

  // 2) Yeterli mum -> doğrulanmış plan
  const envFull = makeEnv();
  const rFull = await callTool(envFull, 'draw_layer', { layer: 'plan', symbol: 'THYAO', timeframe: 'D' });
  assert.equal(rFull.isError, false);
  assert.equal(rFull.body.ok, true);
  assert.equal(rFull.body.verified, true);
  assert.equal(rFull.body.phoneRenderConfirmed, true);
  assert.ok(['long', 'short'].includes(rFull.body.plan.direction));
});

test('P1 (stale / ageMs): kapalı BIST seansında sahte stale=false ve ageMs dolu; açık seansta eski gün içi bar stale=true', async () => {
  // Cumartesi 14:00 TRT (BIST kapalı!) -> Cuma 18:10 TRT kapanış barı ~44 saat önce kapanmış ama stale OLMAMALI!
  // 2026-12-26 Cumartesi 14:00 TRT = 11:00 UTC
  const satNow = Date.UTC(2026, 11, 26, 11, 0, 0);
  const friClose = Date.UTC(2026, 11, 25, 15, 10, 0); // Cuma 18:10 TRT
  const satBist = bistStatus(new Date(satNow));
  assert.equal(satBist.open, false);

  const fClosed = computeFreshness({
    now: satNow,
    deviceClock: new Date(satNow).toISOString(),
    chartClock: new Date(friClose).toISOString(),
    barSpanMs: 86_400_000,
    timeframe: 'D',
    isBist: true,
    marketStatus: satBist,
  });
  assert.equal(fClosed.stale, false, 'BIST kapalıyken cuma kapanışı sahte stale üretmemeli');
  assert.equal(fClosed.bistOpen, false);
  assert.ok(fClosed.ageMs >= 19 * 3600_000, 'ageMs açıkça dönmeli');

  // Akşam 22:30 TRT hafta içi (BIST kapalı)
  const nightNow = Date.UTC(2026, 11, 23, 19, 30, 0); // Çarşamba 22:30 TRT
  const nightBist = bistStatus(new Date(nightNow));
  assert.equal(nightBist.open, false);
  const fNight = computeFreshness({
    now: nightNow,
    deviceClock: new Date(nightNow).toISOString(),
    chartClock: new Date(nightNow - 4 * 3600_000).toISOString(),
    barSpanMs: 900_000,
    timeframe: '15',
    isBist: true,
    marketStatus: nightBist,
  });
  assert.equal(fNight.stale, false);

  // Açık BIST (Çarşamba 14:00 TRT) + 15 dk bar 18 dk gecikmeli (Yahoo normal gecikme) -> stale=false
  const openNow = Date.UTC(2026, 11, 23, 11, 0, 0); // Çarşamba 14:00 TRT
  const openBist = bistStatus(new Date(openNow));
  assert.equal(openBist.open, true);
  const fOpenFresh = computeFreshness({
    now: openNow,
    deviceClock: new Date(openNow).toISOString(),
    chartClock: new Date(openNow - 18 * 60_000).toISOString(),
    barSpanMs: 900_000,
    timeframe: '15',
    isBist: true,
    marketStatus: openBist,
  });
  assert.equal(fOpenFresh.stale, false);
  assert.equal(fOpenFresh.ageMs, 18 * 60_000);

  // Açık BIST + 15 dk bar 2 saat eski -> gerçekten stale=true
  const fOpenOld = computeFreshness({
    now: openNow,
    deviceClock: new Date(openNow).toISOString(),
    chartClock: new Date(openNow - 2 * 3600_000).toISOString(),
    barSpanMs: 900_000,
    timeframe: '15',
    isBist: true,
    marketStatus: openBist,
  });
  assert.equal(fOpenOld.stale, true);
  assert.equal(fOpenOld.staleReason, 'chart_bar_too_old');

  // MCP capture_chart_image kapalı BIST senaryosu: deviceClock taze, chartClock 44 saat önce -> stale=false + ageMs meta'da
  const envCap = makeEnv({
    phoneCall: async () => ({
      base64: 'AAAA', mimeType: 'image/jpeg', symbol: 'BIST:THYAO', timeframe: 'D', barsAvailable: 220, bytes: 3,
      capturedAt: new Date().toISOString(), deviceClock: new Date().toISOString(),
      chartClock: new Date(Date.now() - 50 * 3600_000).toISOString(),
      barSpanMs: 86_400_000, marketStatus: { open: false, isWeekend: false, label: 'BIST Kapalı' },
      timezone: 'Europe/Istanbul', frameHash: 'abc999',
    }),
  });
  const cap = await callTool(envCap, 'capture_chart_image', {});
  const meta = JSON.parse(cap.content[1].text);
  assert.equal(meta.stale, false);
  assert.ok(Number.isFinite(meta.ageMs) && meta.ageMs > 49 * 3600_000);
  assert.equal(meta.bistOpen, false);
});

test('P2: barsAvailable aktif timeframe\'e göre doğrulanır; eksik channel needs_from_to_through + example döner', async () => {
  const env = makeEnv();
  // 1) Eksik channel (2 nokta, through yok) -> needs_from_to_through + example + barsAvailable
  const badCh = await callTool(env, 'draw_custom_sketch', {
    symbol: 'THYAO', timeframe: '15',
    items: [{ kind: 'channel', points: [{ bar: 10, price: 305 }, { bar: 50, price: 320 }] }],
  });
  assert.equal(badCh.isError, true);
  assert.equal(badCh.body.error, 'needs_from_to_through');
  assert.equal(badCh.body.reason, 'needs_from_to_through');
  assert.ok(badCh.body.hint && badCh.body.hint.includes('through'));
  assert.equal(badCh.body.example.items[0].kind, 'channel');
  assert.ok(badCh.body.example.items[0].from && badCh.body.example.items[0].to && badCh.body.example.items[0].through);
  assert.ok(Number.isFinite(badCh.body.barsAvailable) && badCh.body.barsAvailable > 0);

  // 2) Geçerli 3 noktalı channel -> verified:true
  const okCh = await callTool(env, 'draw_custom_sketch', {
    symbol: 'THYAO', timeframe: '15',
    items: [{
      kind: 'channel',
      from: { bar: 20, price: 300 },
      to: { bar: 60, price: 315 },
      through: { bar: 40, price: 316 },
      label: 'Yükselen kanal',
    }],
  });
  assert.equal(okCh.isError, false);
  assert.equal(okCh.body.verified, true);
  assert.equal(okCh.body.phoneRenderConfirmed, true);
  assert.ok(Number.isFinite(okCh.body.barsAvailable));

  // 3) Aktif timeframe (15dk, 80 bar) için aralık dışı bar: 150 -> out_of_range + barsAvailable
  const outOfRange = await callTool(env, 'draw_custom_sketch', {
    symbol: 'THYAO', timeframe: '15',
    items: [{ kind: 'line', points: [{ bar: 10, price: 300 }, { bar: 150, price: 320 }] }],
  });
  assert.equal(outOfRange.isError, true);
  assert.equal(outOfRange.body.reason, 'out_of_range');
  assert.ok(Number.isFinite(outOfRange.body.barsAvailable) && outOfRange.body.barsAvailable < 150);

  // 4) open_asset ve get_phone_status barsAvailable döner
  const oa = await callTool(env, 'open_asset', { symbol: 'THYAO', timeframe: '15' });
  assert.equal(oa.body.ok, true);
  assert.ok(oa.body.barsAvailable > 0);
  const ps = await callTool(env, 'get_phone_status', {});
  assert.ok(ps.body.barsAvailable > 0);
});

test('P3: sürüm ve gözlemlenebilirlik alanları tüm uçlarda ayrı ve tutarlı (worker/app sürümü / build / schema 2026-12-26.v7)', async () => {
  const env = makeEnv();
  assert.equal(MCP_TOOLS.length, 40);
  const h = await worker.fetch(new Request(`${BASE}/health`), env);
  const hj = await h.json();
  assert.equal(hj.version, WORKER_VERSION);
  assert.equal(hj.workerVersion, WORKER_VERSION);
  assert.equal(hj.appVersion, APP_VERSION);
  assert.equal(hj.build, APP_BUILD);
  assert.equal(hj.schemaVersion, '2026-12-26.v7');
  assert.ok(Array.isArray(hj.changelog) && hj.changelog.length >= 2);
  assert.ok(hj.releaseNotes && hj.releaseNotes.p0 && hj.releaseNotes.p1 && hj.releaseNotes.p2 && hj.releaseNotes.p3);

  const init = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { role: 'full' });
  assert.equal(init.result.serverInfo.version, WORKER_VERSION);
  assert.equal(init.result.serverInfo.appVersion, APP_VERSION);
  assert.equal(init.result.serverInfo.build, APP_BUILD);
  assert.equal(init.result.serverInfo.schemaVersion, '2026-12-26.v7');

  const st = await callTool(env, 'get_market_status', {});
  assert.equal(st.body.version, WORKER_VERSION);
  assert.equal(st.body.workerVersion, WORKER_VERSION);
  assert.equal(st.body.appVersion, APP_VERSION);
  assert.equal(st.body.build, APP_BUILD);
  assert.equal(st.body.schemaVersion, '2026-12-26.v7');

  const ps = await callTool(env, 'get_phone_status', {});
  assert.equal(ps.body.workerVersion, WORKER_VERSION);
  assert.equal(ps.body.phoneAppVersion, APP_VERSION);
  assert.equal(ps.body.phoneBuild, APP_BUILD);
  assert.equal(ps.body.phoneSchemaVersion, '2026-12-26.v7');
  assert.equal(ps.body.rttMs, 42);
});

test('Audit: PhoneRelay ping->pong RTT ve clockSkew saklar ve /internal/status üzerinden döner', async () => {
  const store = new Map();
  let att = null;
  const sent = [];
  const fakeWs = {
    deserializeAttachment: () => att,
    serializeAttachment: (v) => { att = v; },
    send: (m) => sent.push(JSON.parse(m)),
    close: () => {},
  };
  const relay = new PhoneRelay({ storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v), delete: async (k) => store.delete(k) }, getWebSockets: () => [fakeWs] });
  const sentAt = Date.now() - 35;
  await relay.webSocketMessage(fakeWs, JSON.stringify({
    type: 'ping', clientSentAt: sentAt, foreground: true, permissions: 'full',
    activeAsset: { symbol: 'BIST:THYAO', timeframe: '15', barsAvailable: 80 },
    appVersion: APP_VERSION, build: APP_BUILD, schemaVersion: SCHEMA_VERSION,
  }));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, 'pong');
  assert.equal(sent[0].clientSentAt, sentAt);
  assert.ok(Number.isFinite(sent[0].serverAt));
  assert.equal(att.build, APP_BUILD);
  assert.equal(att.schemaVersion, '2026-12-26.v7');
  assert.equal(att.activeAsset.timeframe, '15');
  assert.equal(att.activeAsset.barsAvailable, 80);

  const stRes = await relay.fetch(new Request('https://relay.internal/internal/status'));
  const stJson = await stRes.json();
  assert.equal(stJson.build, APP_BUILD);
  assert.equal(stJson.schemaVersion, '2026-12-26.v7');
  assert.equal(stJson.activeAsset.timeframe, '15');
});
