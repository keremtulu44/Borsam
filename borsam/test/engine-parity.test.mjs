// TEK MOTOR eşitlik kapısı (v7.5.2 temizliği):
// Uygulama kopyası (`borsam/src/analysis.js` + `scorecard.js`) ile Worker motoru
// (`src/lib/analysis.js` + `scorecard.js`) aynı girdide birebir aynı çıktıyı üretmek zorunda.
// Aksi halde aynı hisse telefonda ve bulutta farklı skor/bölge gösterir.
// Worker dosyaları yoksa (bağımsız uygulama paketi) test atlanır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as AppA from '../src/analysis.js';
import { scorecard as appScorecard } from '../src/scorecard.js';

const workerAnalysisUrl = new URL('../../src/lib/analysis.js', import.meta.url);
const workerScoreUrl = new URL('../../src/lib/scorecard.js', import.meta.url);
const hasWorker = existsSync(workerAnalysisUrl) && existsSync(workerScoreUrl);

const DAY = 86_400_000;
const T0 = 1735689600000;
const makeBars = (n = 240) => Array.from({ length: n }, (_, i) => {
  const wave = Math.sin(i / 9) * 8 + Math.sin(i / 3.7) * 2 + i * 0.12;
  const close = +(300 + wave).toFixed(2);
  const open = +(close - Math.sin(i * 1.7) * 1.4).toFixed(2);
  return {
    time: T0 + i * DAY,
    open,
    close,
    high: +(Math.max(open, close) + 1.8 + (i % 5) * 0.3).toFixed(2),
    low: +(Math.min(open, close) - 1.8 - (i % 4) * 0.3).toFixed(2),
    volume: 100_000 + (i % 7) * 25_000,
  };
});

test('TEK MOTOR: uygulama ve Worker analiz motorları birebir aynı çıktıyı üretir', async (t) => {
  if (!hasWorker) {
    t.skip('Worker motoru bulunamadı (bağımsız uygulama paketi)');
    return;
  }
  const W = await import(workerAnalysisUrl.href);
  const { scorecard: workerScorecard } = await import(workerScoreUrl.href);
  const bars = makeBars();
  const now = bars.at(-1).time + 10 * DAY;

  // Saf göstergeler
  assert.deepEqual(AppA.cleanTail(bars), W.cleanTail(bars), 'cleanTail');
  assert.deepEqual(AppA.closedBars(bars, 'D', now), W.closedBars(bars, 'D', now), 'closedBars');
  const sessionNow = bars.at(-1).time + 9 * 3600_000;
  assert.deepEqual(AppA.closedBars(bars, 'D', sessionNow, true), W.closedBars(bars, 'D', sessionNow, true), 'BIST seans kapanışı');
  assert.equal(AppA.closedBars(bars, 'D', sessionNow, true).length, bars.length);
  assert.equal(AppA.closedBars(bars, 'D', sessionNow, false).length, bars.length - 1);
  assert.equal(AppA.BIST_DAILY_SPAN_MS, W.BIST_DAILY_SPAN_MS);
  assert.equal(AppA.rsi(bars.map((b) => b.close)), W.rsi(bars.map((b) => b.close)), 'rsi');
  assert.equal(AppA.atr(bars), W.atr(bars), 'atr');
  assert.deepEqual(AppA.emaSeries(bars.map((b) => b.close), 20), W.emaSeries(bars.map((b) => b.close), 20), 'emaSeries');
  assert.deepEqual(AppA.macd(bars.map((b) => b.close)), W.macd(bars.map((b) => b.close)), 'macd');
  assert.deepEqual(AppA.bollinger(bars.map((b) => b.close)), W.bollinger(bars.map((b) => b.close)), 'bollinger');
  assert.deepEqual(AppA.performance(bars), W.performance(bars), 'performance');
  assert.equal(AppA.barSpanMs(bars), W.barSpanMs(bars), 'barSpanMs');

  // Yapı / bölgeler / desenler (zoneId TF öneki ve ATR genişlik sınırı dahil)
  assert.deepEqual(AppA.supportResistance(bars), W.supportResistance(bars), 'supportResistance');
  assert.deepEqual(AppA.zoneSet(bars, { tf: '15' }), W.zoneSet(bars, { tf: '15' }), 'zoneSet(15)');
  assert.deepEqual(AppA.zoneSet(bars), W.zoneSet(bars), 'zoneSet(D)');
  assert.deepEqual(AppA.structure(bars), W.structure(bars), 'structure');
  assert.deepEqual(AppA.trendLines(bars), W.trendLines(bars), 'trendLines');
  assert.deepEqual(AppA.channel(bars), W.channel(bars), 'channel');
  assert.deepEqual(AppA.fibonacci(bars), W.fibonacci(bars), 'fibonacci');
  assert.deepEqual(AppA.fairValueGaps(bars, { max: 4 }), W.fairValueGaps(bars, { max: 4 }), 'fairValueGaps');
  assert.deepEqual(AppA.orderBlocks(bars, { perSide: 2 }), W.orderBlocks(bars, { perSide: 2 }), 'orderBlocks');
  assert.deepEqual(AppA.liquidity(bars), W.liquidity(bars), 'liquidity');
  assert.deepEqual(AppA.patterns(bars), W.patterns(bars), 'patterns');
  assert.deepEqual(AppA.tradePlan(bars), W.tradePlan(bars), 'tradePlan');
  assert.deepEqual(AppA.anchors(bars), W.anchors(bars), 'anchors');

  // trendBand dar/gevşek bant
  assert.deepEqual(
    AppA.trendBand({ now: 300.1 }, { now: 300.2 }, 300),
    W.trendBand({ now: 300.1 }, { now: 300.2 }, 300),
    'trendBand dar bant',
  );
  assert.deepEqual(
    AppA.trendBand({ now: 290 }, { now: 320 }, 300),
    W.trendBand({ now: 290 }, { now: 320 }, 300),
    'trendBand geniş bant',
  );

  // facts: trendCizgisi + islemSenaryosu dahil birebir
  const asOfMs = bars.at(-1).time + DAY;
  assert.deepEqual(AppA.facts(bars, { asOfMs }), W.facts(bars, { asOfMs }), 'facts(asOfMs)');
  assert.deepEqual(AppA.facts(bars), W.facts(bars), 'facts()');

  // Skor kartı: skor, parçalar, cap ve şeffaf kırılım birebir
  const appSc = appScorecard(bars);
  const workerSc = workerScorecard(bars);
  assert.deepEqual(appSc, workerSc, 'scorecard');
  assert.equal(typeof appSc.scoreBreakdown.formula, 'string', 'scoreBreakdown taşınmalı');
  assert.equal(appSc.scoringProfile, 'full-v2');
  assert.equal(appSc.legacyProfile, 'full-v1');
});
