import test from 'node:test';
import assert from 'node:assert/strict';
import { scorecard, scorecardText } from '../src/scorecard.js';
import { INDICATOR_GROUPS, MA_PRESETS } from '../src/indicators.js';
import { sparkPath } from '../src/analysis.js';
import { parse } from '../src/commands.js';

const bars = (fn, n = 260) => Array.from({ length: n }, (_, i) => {
  const c = fn(i);
  return { time: i * 864e5, open: c, high: c * 1.01, low: c * 0.99, close: c, volume: 1000 + i };
});

test('teknik skor: yükselen seride güçlenir, düşende zayıflar, 0-100 aralığında', () => {
  const up = scorecard(bars((i) => 100 + i * 0.5));
  const down = scorecard(bars((i) => 230 - i * 0.5));
  assert.ok(up.score >= 55, `up=${up.score}`);
  assert.ok(down.score <= 45, `down=${down.score}`);
  assert.ok(up.score > down.score);
  for (const s of [up, down]) {
    assert.ok(s.score >= 0 && s.score <= 100);
    assert.equal(s.parts.length, 4);
    assert.match(s.label, /görünüm|Görünüm/);
  }
  assert.match(scorecardText(bars((i) => 100 + i * 0.5), 'TEST'), /Teknik skor: \d+\/100/);
  assert.equal(scorecard(bars((i) => 100, 3)), null);
});

test('indikatör kataloğu: gruplar, çakışmasız kimlikler, MA hazırları', () => {
  const ids = INDICATOR_GROUPS.flatMap((g) => g.items.map((i) => i.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['moving-average', 'rsi', 'macd', 'bollinger-bands', 'supertrend', 'vwap']) assert.ok(ids.includes(id), id);
  assert.equal(INDICATOR_GROUPS.length, 4);
  assert.deepEqual(MA_PRESETS.map((p) => p.length), [20, 50, 200]);
  for (const g of INDICATOR_GROUPS) for (const i of g.items) assert.ok(i.name && i.hint, i.id);
});

test('sparkline yolu sınırlarda kalır', () => {
  const d = sparkPath([10, 20, 5, 15]);
  const pts = d.split(' ').map((s) => s.split(',').map(Number));
  assert.equal(pts.length, 4);
  for (const [x, y] of pts) assert.ok(x >= 0 && x <= 72 && y >= 0 && y <= 26);
  assert.equal(sparkPath([5]), '');
  assert.equal(sparkPath([]), '');
});

test('komutlar: skor ve çoklu zaman dilimi, varlık önekli', () => {
  const s1 = parse('teknik skoru göster');
  assert.deepEqual(s1.actions.map((a) => a.type), ['scorecard']);
  const s2 = parse('GARAN skoru');
  assert.equal(s2.actions[0].type, 'symbol'); assert.equal(s2.actions[0].ticker, 'GARAN');
  assert.equal(s2.actions[1].type, 'scorecard');
  const s3 = parse('altın için çoklu zaman dilimi özetle');
  assert.equal(s3.actions[0].type, 'asset'); assert.equal(s3.actions.at(-1).type, 'mtf');
  const m = parse('mtf');
  assert.equal(m.actions.at(-1).type, 'mtf');
});
