// Borsam v7.4.0 (build 12 / şema 2026-12-25.v4) — BOR paketi regresyon testleri.
// DATA-09, SCAN-10, CONS-10, PHONE-13/14/15. Her test, düzeltmenin ÖNCE/SONRA davranışını
// doğrudan JSON üzerinden doğrular (iddia değil kanıt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTool, MCP_TOOLS } from '../src/mcp.js';
import { barCloseEstimate, barCloseAt, closedBars, liveBarOf, seriesMeta, spanFromTf, scanBist, getQuote, SCAN_PRESETS } from '../src/market.js';
import { scorecard } from '../src/lib/scorecard.js';
import { zoneSet, trendBand, cleanTail } from '../src/lib/analysis.js';

const DAY = 86_400_000;

function yahoo({ n = 240, stepSec = 86_400, nowMs = Date.now(), base = 300 } = {}) {
  const nowSec = Math.floor(nowMs / 1000);
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    const cl = +(base + Math.sin(i / 6) * 8 + i * 0.05).toFixed(2);
    ts.push(nowSec - (n - i) * stepSec);
    o.push(+(cl - 0.7).toFixed(2));
    h.push(+(cl + 2.2).toFixed(2));
    l.push(+(cl - 2.1).toFixed(2));
    c.push(cl);
    v.push(140_000 + (i % 5) * 20_000);
  }
  return { chart: { result: [{ meta: { currency: 'TRY' }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null } };
}

const fetchFn = async (path) => {
  const iv = String(path).match(/interval=(1m|5m|15m|30m|60m|1d|1wk|1mo)/)?.[1] ?? '1d';
  const stepSec = iv === '15m' ? 900 : iv === '60m' ? 3600 : 86_400;
  return yahoo({ stepSec, n: stepSec === 86_400 ? 240 : 200 });
};

function ctx(over = {}) {
  return {
    role: 'full',
    fetchFn,
    phoneStatus: async () => ({
      ok: true, connected: true, foreground: true,
      symbol: 'BIST:THYAO', timeframe: '15', barsAvailable: 200,
      activeAsset: { symbol: 'BIST:THYAO', timeframe: '15', barsAvailable: 200 },
    }),
    phoneCall: async (method, params = {}) => {
      if (method === 'capture_chart_image') {
        return {
          base64: 'AAAA', mimeType: 'image/jpeg', symbol: 'BIST:THYAO', timeframe: params.timeframe ?? '15',
          barsAvailable: 200, loadedBars: 240, bytes: 3,
          capturedAt: new Date().toISOString(), deviceClock: new Date().toISOString(),
          chartClock: params.chartClock ?? new Date(Date.now() - 20 * 60_000).toISOString(),
          barSpanMs: params.barSpanMs, marketStatus: params.marketStatus,
          viewport: { firstBarIndex: 150, lastBarIndex: 199, barsVisible: 50, minPrice: 280, maxPrice: 320, barIndexBase: 'phone' },
          timezone: 'Europe/Istanbul', frameHash: 'abc12345',
        };
      }
      return { ok: true, symbol: params.symbol ?? 'BIST:THYAO', timeframe: params.timeframe ?? '15', drawn: 1, rendered: 1, barsAvailable: 200, warnings: [] };
    },
    ...over,
  };
}

const call = async (name, args = {}, over = {}) => {
  const res = await runTool(name, args, ctx(over));
  const text = res.content?.find((x) => x.type === 'text')?.text ?? '{}';
  return { isError: Boolean(res.isError), body: JSON.parse(text), content: res.content };
};

// ---------------------------------------------------------------- DATA-09
test('DATA-09: günlük BIST barının kapanışı seans kapanışıdır (18:10 TRT), gelecek kapanış uyarılır', async () => {
  // 2026-12-25 06:30Z = 09:30 TRT barı → kapanış 18:10 TRT = 15:10Z (ertesi gün DEĞİL).
  const barTime = Date.UTC(2026, 11, 25, 6, 30);
  assert.equal(barCloseEstimate(barTime, 'D', true), Date.UTC(2026, 11, 25, 15, 10));
  assert.equal(barCloseEstimate(barTime, 'D', true) - barTime, 8 * 3600_000 + 40 * 60_000);
  assert.notEqual(barCloseEstimate(barTime, 'D', true), barCloseAt(barTime, 'D'), 'time+24s kullanılmamalı');
  // 15 dk bar: kapanış = açılış + 15 dk
  assert.equal(spanFromTf('15'), 900_000);
  assert.equal(barCloseEstimate(Date.UTC(2026, 11, 25, 7, 0), '15', true), Date.UTC(2026, 11, 25, 7, 15));

  // quote: canlı barın kapanışı gelecekteyse barCloseInFuture + uyarı döner, kapanış ERTESİ güne taşmaz.
  const q = await getQuote('THYAO', { fetchFn });
  assert.equal(typeof q.price, 'number', 'price geriye dönük uyum için sayı kalmalı');
  assert.ok(q.priceInfo?.live?.value > 0 && q.priceInfo?.lastClosedBar?.value > 0, 'priceInfo canlı/kapalı ayrımı');
  assert.equal(q.barsAvailableMeaning, 'seriesLength');
  assert.equal(q.series?.barIndexBase, 'cloud');
  if (q.barCloseInFuture) assert.ok(q.warnings.includes('live_bar_close_in_future'));
  const closeMs = Date.parse(q.lastBarClosedAt);
  assert.ok(Number.isFinite(closeMs), 'lastBarClosedAt ISO olmalı');
  // Günlük bar için kapanış, bar açılışından en fazla 8s40dk sonrası olabilir.
  assert.ok(closeMs - Date.parse(q.asOf) <= 8 * 3600_000 + 40 * 60_000 + 1000);
});

test('DATA-09/BIST seans: 18:10 sonrası günlük bar canlı değil, kapalı seriye girer', () => {
  const lastOpen = Date.UTC(2026, 11, 25, 6, 30); // 09:30 TRT
  const bars = Array.from({ length: 25 }, (_, i) => ({
    time: lastOpen - (24 - i) * DAY,
    open: 100, high: 102, low: 99, close: 100 + i, volume: 1000,
  }));
  const afterClose = Date.UTC(2026, 11, 25, 16, 0); // 19:00 TRT
  const bistLive = liveBarOf(bars, 'D', afterClose, true);
  assert.equal(bistLive.live, false);
  assert.equal(bistLive.barClosedAt, barCloseEstimate(lastOpen, 'D', true));
  assert.equal(closedBars(bars, 'D', afterClose, true).at(-1).time, lastOpen);
  assert.equal(closedBars(bars, 'D', afterClose, false).at(-1).time, bars.at(-2).time);
  assert.equal(liveBarOf(bars, 'D', afterClose, false).live, true, 'küresel günlük bar UTC gece yarısında kapanır');
});

test('DATA-09/quote: kapalı son barda canlı etiketleri ve meta atıf convention tutarlı', async () => {
  const oldFetch = async () => yahoo({ n: 30, nowMs: Date.now() - 3 * DAY });
  const bist = await getQuote('THYAO', { fetchFn: oldFetch });
  assert.equal(bist.live, false);
  assert.equal(bist.priceInfo.live.live, false);
  assert.equal(bist.meta.asOf, bist.asOf);
  assert.equal(bist.meta.asOfConvention, 'live_bar_open');
  assert.equal(bist.meta.lastBarClosedAt, bist.lastBarClosedAt);

  const global = await getQuote('USDTRY', { fetchFn: oldFetch });
  assert.equal(global.live, false);
  assert.equal(global.priceInfo.live.live, false);
  assert.equal(global.meta.barTimestampConvention, 'utc');
  assert.equal(global.meta.asOfConvention, 'live_bar_open');
});

// ---------------------------------------------------------------- SCAN-10
test('SCAN-10: geçersiz universe/preset reddedilir, filtreler kelepçelenir, tieGroup ve zaman dilimi raporlanır', async () => {
  const bad = await call('scan_bist', { universe: 'bist999' });
  assert.equal(bad.isError, true);
  assert.equal(bad.body.reason, 'invalid_enum');
  assert.equal(bad.body.code, 'invalid_universe');
  assert.deepEqual(bad.body.allowed, ['bist30', 'bist50']);

  const badPreset = await call('scan_bist', { universe: 'bist30', preset: 'moon' });
  assert.equal(badPreset.isError, true);
  assert.equal(badPreset.body.code, 'invalid_preset');
  assert.ok(Array.isArray(badPreset.body.allowed) && badPreset.body.allowed.includes('oversold'));
  const scanSpec = MCP_TOOLS.find((tool) => tool.name === 'scan_bist');
  assert.deepEqual(scanSpec.inputSchema.properties.preset.enum, SCAN_PRESETS, 'schema ve doğrulayıcı preset listesi aynı olmalı');

  // Filtre sınırları: minScore 101 → 100 uygulanır ve uyarı döner.
  const scan = await scanBist('bist30', { preset: 'all', minScore: 101, limit: 5, timeframe: 'D' }, { fetchFn });
  assert.equal(scan.ok, true);
  assert.ok(scan.warnings.some((w) => /filter_out_of_range/.test(w)), 'kelepçeleme uyarısı görünmeli');
  assert.equal(scan.filtersApplied.minScore, 100);
  assert.ok(scan.presetConfig && scan.presetConfig.oversoldRsi === 30 && scan.presetConfig.overboughtRsi === 70);
  assert.ok(scan.presetConfig.volumeRatio === 1.5 && scan.presetConfig.score === 65 && scan.presetConfig.squeezeWidthPct === 9);
  assert.equal(scan.breadth.scanned, scan.breadth.total);
  assert.equal(typeof scan.breadth.advancers, 'number');
  assert.equal(scan.returned, (scan.rows ?? []).length);
  assert.equal(scan.timeframe, 'D');
  const row = (scan.rows ?? scan.results ?? [])[0];
  if (row) {
    for (const k of ['rank', 'code', 'price', 'changePct', 'score', 'scoreBreakdown', 'rsi', 'volumeRatio']) {
      assert.ok(k in row, `satırda ${k} alanı olmalı`);
    }
  }
  // tieGroup: eşit skorlar açıkça raporlanır (6 hisse 85'te eşitlenebiliyordu).
  assert.ok('tieGroup' in scan);
});

test('SCAN-10/zaman dilimi: scan_bist timeframe alır; geçersiz dilim invalid_timeframe döner', async () => {
  const s15 = await scanBist('bist30', { preset: 'all', limit: 3, timeframe: '15' }, { fetchFn });
  assert.equal(s15.ok, true);
  assert.equal(s15.timeframe, '15');
  const res = await call('scan_bist', { universe: 'bist30', timeframe: '7h' });
  assert.equal(res.isError, true);
  assert.equal(res.body.code, 'invalid_timeframe');
  assert.ok(res.body.allowed.includes('15') && res.body.allowed.includes('D'));
  const directBad = await scanBist('bist30', { preset: 'all', timeframe: '7h' }, { fetchFn });
  assert.equal(directBad.ok, false);
  assert.equal(directBad.code, 'invalid_timeframe');
});

// ---------------------------------------------------------------- PHONE-15
test('PHONE-15: geçersiz timeframe sessizce D olmaz; kısa yazım normalize edilir', async () => {
  const bad = await call('get_full_analysis', { symbol: 'THYAO', timeframe: 'günlük' });
  assert.equal(bad.isError, true);
  assert.equal(bad.body.reason, 'invalid_enum');
  assert.equal(bad.body.code, 'invalid_timeframe');
  assert.equal(bad.body.field, 'timeframe');
  assert.equal(bad.body.value, 'günlük');
  assert.ok(bad.body.allowed.length === 10);

  const ok = await call('get_full_analysis', { symbol: 'THYAO', timeframe: '1h' });
  assert.equal(ok.isError, false);
  assert.equal(ok.body.timeframe, '60');
  assert.equal(ok.body.timeframeRequested, '1h');
});

// ---------------------------------------------------------------- PHONE-14
test('PHONE-14: barsAvailable tek anlam taşımaz — seriesLength/returned/indicatorBars ayrı alanlar', async () => {
  const r = await call('get_candles', { symbol: 'THYAO', timeframe: 'D', limit: 120 });
  assert.equal(r.isError, false);
  const d = r.body;
  assert.equal(d.barsAvailableMeaning, 'seriesLength');
  assert.equal(d.barsAvailable, d.seriesLength);
  assert.equal(d.returned, d.candles.length);
  assert.equal(d.loadedBars, null, 'bulutta telefon barı yüklenmez');
  assert.equal(d.series.barIndexBase, 'cloud');
  assert.ok(d.series.firstBarTime && d.series.lastBarTime);
  assert.equal(d.meta.indicatorBars, d.meta.barCount);
  assert.equal(d.meta.returnedBars, d.candles.length);
  assert.equal(d.meta.barTimestampConvention, 'yahoo_0930');
  assert.equal(d.meta.scoringProfile, 'full-v2');
  assert.equal(d.meta.legacyProfile, 'full-v1');
});

// ---------------------------------------------------------------- PHONE-13
test('PHONE-13: kare tazeliği seans + zaman dilimine göre; viewport meta ile döner', async () => {
  const mkCap = (over) => async () => ({
    base64: 'AAAA', mimeType: 'image/jpeg', symbol: 'BIST:THYAO', barsAvailable: 200,
    capturedAt: new Date().toISOString(), deviceClock: new Date().toISOString(),
    frameHash: 'x', ...over,
  });
  const run = async (over) => call('capture_chart_image', {}, { phoneCall: mkCap(over) });

  // 1) Açık seans + 15 dk grafik + 45 dk eski kare → stale=true (eşik 2 bar = 30 dk)
  const stale = await run({
    timeframe: '15', barSpanMs: 900_000, marketStatus: { open: true, label: 'BIST Açık' },
    chartClock: new Date(Date.now() - 45 * 60_000).toISOString(),
    viewport: { firstBarIndex: 150, lastBarIndex: 199, barsVisible: 50, minPrice: 280, maxPrice: 320 },
  });
  const m1 = stale.body.meta;
  assert.equal(m1.stale, true);
  assert.ok(['chart_bar_too_old', 'age_exceeded'].includes(m1.staleReason), `beklenmeyen reason: ${m1.staleReason}`);
  assert.ok(m1.ageThresholdMs >= 2 * 900_000);
  assert.equal(m1.viewport.firstBarIndex, 150);
  assert.equal(m1.delayed, false);

  // 2) Kapalı seans + günlük grafik + 50 saat eski kare → stale=false
  const closed = await run({
    timeframe: 'D', barSpanMs: DAY, marketStatus: { open: false, label: 'BIST Kapalı' },
    chartClock: new Date(Date.now() - 50 * 3600_000).toISOString(),
  });
  const m2 = closed.body.meta;
  assert.equal(m2.stale, false);
  assert.equal(m2.delayed, true);
  assert.ok(m2.ageMs > 49 * 3600_000);

  // 3) barSpanMs yoksa zaman diliminden türetilir (1 dk grafik + 7 dk eski kare → stale)
  const noSpan = await run({
    timeframe: '1', marketStatus: { open: true, label: 'BIST Açık' },
    chartClock: new Date(Date.now() - 7 * 60_000).toISOString(),
  });
  assert.equal(noSpan.body.meta.barSpanMs, spanFromTf('1'));
  assert.equal(noSpan.body.meta.stale, true);
});

// ---------------------------------------------------------------- CONS-10
test('CONS-10: zoneId zaman dilimi önekli, bölge genişliği ATR ile sınırlı, trendBand anlamsızsa geçersiz', async () => {
  const bars = cleanTail(yahoo({ n: 240 }).chart.result[0].timestamp.map((s, i) => {
    const q = yahoo({ n: 240 }).chart.result[0].indicators.quote[0];
    return { time: s * 1000, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] };
  })).bars;

  const z15 = zoneSet(bars, { tf: '15' });
  const zD = zoneSet(bars, { tf: 'D' });
  assert.ok(z15.zones.length > 0);
  for (const z of z15.zones) {
    assert.match(z.zoneId, /^15-[DR]-\d+-\d+$/, `zoneId dilim önekli olmalı: ${z.zoneId}`);
    assert.ok(z.widthAtr == null || z.widthAtr <= 1.2001, `bölge genişliği ATR sınırını aşmamalı: ${z.widthAtr}`);
    if (z.lowConfidenceZone) assert.ok(Number.isFinite(z.originalLow) && Number.isFinite(z.originalHigh));
  }
  assert.notEqual(z15.zones[0].zoneId, zD.zones[0].zoneId, 'aynı bölge farklı dilimde farklı kimlik taşır');
  const alias = zoneSet(bars, { timeframe: '60' });
  assert.match(alias.zones[0].zoneId, /^60-/, 'timeframe alan adı da kabul edilir');

  // trendBand: fiyatın %0,15'inden dar bant geçersiz sayılır (BOR-20).
  const price = bars.at(-1).close;
  const tight = trendBand({ now: price * 1.0002 }, { now: price * 1.0004 }, price);
  assert.equal(tight.gecerli, false);
  assert.match(tight.not, /%0,15/);
  const wide = trendBand({ now: price * 0.97 }, { now: price * 1.03 }, price);
  assert.equal(wide.gecerli, true);
  assert.ok(wide.bandYuzde > 0);
});

test('CONS-10/skor: scoreBreakdown cap ve formülü açıkça taşır', async () => {
  const bars = cleanTail(yahoo({ n: 240 }).chart.result[0].timestamp.map((s, i) => {
    const q = yahoo({ n: 240 }).chart.result[0].indicators.quote[0];
    return { time: s * 1000, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] };
  })).bars;
  const sc = scorecard(bars);
  const b = sc.scoreBreakdown;
  assert.ok(b, 'scoreBreakdown zorunlu');
  assert.equal(b.baseline, 50);
  assert.equal(b.maxParts, 57);
  assert.ok(b.cap === 85 || b.cap === 100);
  assert.equal(b.scaledParts, b.parts);
  assert.equal(b.raw, b.baseline + b.parts - b.penalty);
  assert.equal(sc.score, Math.min(b.cap, b.raw));
  assert.match(b.formula, /min\(cap, 50 \+ Σparça/);
  if (b.cap === 85) assert.equal(b.capReason, 'volume_unconfirmed');
  assert.equal(sc.legacyProfile, 'full-v1');
});

test('CONS-10/meta: seriesMeta asOf ve lastBarClosedAt aynı kaynaktan, kapanış ertesi güne taşmaz', () => {
  const bars = [{ time: Date.UTC(2026, 11, 24, 6, 30), open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 }];
  const meta = seriesMeta(bars, { tf: 'D', isBist: true, returnedBars: 1 });
  assert.equal(meta.asOf, meta.lastBarClosedAt);
  assert.equal(meta.asOf, new Date(Date.UTC(2026, 11, 24, 15, 10)).toISOString());
  assert.equal(meta.asOfConvention, 'bist_session_close');
  assert.equal(meta.barTimestampConvention, 'yahoo_0930');
  assert.equal(meta.scoringProfile, 'full-v2');
});
