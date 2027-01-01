import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scorecard as appScorecard } from '../borsam/src/scorecard.js';
import { scorecard as workerScorecard } from '../src/lib/scorecard.js';

const DAY = 86_400_000;
const makeBars = (fn, { volume = (i) => 1000 + i, n = 240 } = {}) => Array.from({ length: n }, (_, i) => {
  const close = fn(i);
  return {
    time: 1_735_689_600_000 + i * DAY,
    open: close, high: close + 1, low: close - 1, close,
    volume: volume(i),
  };
});
const engines = [['uygulama', appScorecard], ['worker', workerScorecard]];

for (const [name, scorecard] of engines) {
  test(`${name}: nötr seride yapay güçlü skor üretilmez`, () => {
    const sc = scorecard(makeBars(() => 100));
    assert.ok(sc, 'skor üretilmeli');
    assert.equal(sc.parts[0].rawPts, 0, 'fiyat ortalamaya eşitse trend nötr');
    assert.equal(sc.parts[1].rawPts, 0, 'sıfır RSI/MACD katkısı nötr');
    assert.ok(sc.score >= 45 && sc.score < 65, `nötr skor şişmemeli: ${sc.score}`);
    assert.match(sc.label, /Nötr görünüm/);
    assert.equal(sc.tone, 'mid');
  });

  test(`${name}: negatif momentum/konum katkılarında ceza kaybolmaz`, () => {
    const sc = scorecard(makeBars((i) => 230 - i * 0.5));
    const negative = sc.parts.filter((p) => p.rawPts < 0);
    assert.ok(negative.length >= 2, 'negatif bileşenler imzalı değerle raporlanmalı');
    assert.equal(sc.penalty, sc.parts.reduce((sum, p) => sum + p.penalty, 0));
    assert.ok(sc.penalty > sc.trendPenalty, 'yalnız trend cezası değil tüm negatif katkılar düşülmeli');
    assert.equal(sc.scoreBreakdown.penalty, sc.penalty);
    assert.equal(sc.scoreBreakdown.net, sc.scoreBreakdown.parts - sc.penalty);
    for (const p of sc.parts) assert.ok(p.pts == null || (p.pts >= 0 && p.pts <= p.max));
  });

  test(`${name}: hacim eksik normalize ve imzalı kırılım şeffaf`, () => {
    const sc = scorecard(makeBars((i) => 100 + i * 0.5, { volume: () => 0 }));
    const volume = sc.parts.find((p) => p.label === 'Hacim / Oynaklık');
    assert.equal(volume.pts, null);
    assert.equal(volume.excluded, true);
    assert.ok(sc.scoreBreakdown.scale > 1);
    assert.match(sc.scoreBreakdown.effectiveFormula, /ölçek/);
    assert.equal(sc.scoreBreakdown.unboundedRaw, sc.scoreBreakdown.baseline + sc.scoreBreakdown.scaledNet);
    assert.ok(sc.score >= 0 && sc.score <= 100);
  });
}
