import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { hamScorecard as appHam, hamScorecardText as appHamText } from '../src/ham-score.js';

const workerHamUrl = new URL('../../src/lib/ham-score.js', import.meta.url);
const DAY = 86_400_000;
const T0 = 1735689600000;
const makeBars = (n = 240) => Array.from({ length: n }, (_, i) => {
  const close = +(300 + Math.sin(i / 9) * 8 + Math.sin(i / 3.7) * 2 + i * 0.12).toFixed(2);
  const open = +(close - Math.sin(i * 1.7) * 1.4).toFixed(2);
  return {
    time: T0 + i * DAY, open, close,
    high: +(Math.max(open, close) + 1.8 + (i % 5) * 0.3).toFixed(2),
    low: +(Math.min(open, close) - 1.8 - (i % 4) * 0.3).toFixed(2),
    volume: 100_000 + (i % 7) * 25_000,
  };
});

test('TEK MOTOR: uygulama ve Worker Ham native çıktısı/metni birebir aynıdır', async (t) => {
  if (!existsSync(workerHamUrl)) {
    t.skip('Worker Ham motoru bulunamadı (bağımsız uygulama paketi)');
    return;
  }
  const worker = await import(workerHamUrl.href);
  const bars = makeBars();
  const app = appHam(bars);
  const cloud = worker.hamScorecard(bars);
  assert.deepEqual(app, cloud);
  assert.equal(appHamText(bars), worker.hamScorecardText(bars));
  assert.equal(app.familyDecisionScore >= -100 && app.familyDecisionScore <= 100, true);
  assert.equal(app.decisionQuality >= 0 && app.decisionQuality <= 100, true);
  for (const key of ['score', 'total', 'scoreBreakdown']) {
    assert.equal(Object.hasOwn(app, key), false, `Ham native çıktısında ${key} alan olmamalı`);
  }
});
