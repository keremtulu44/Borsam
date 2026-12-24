import test from 'node:test';
import assert from 'node:assert/strict';
import { declutter } from '../src/draw.js';

const RANGE = 420; // gapPx=30 -> gap = 420*30/420 = 30 fiyat birimi; maxShift 95px -> 95 birim
const run = (prices, opts = {}) => declutter(prices.map((price) => ({ price })), RANGE, opts);

test('ayrık etiketler kıpırdamaz', () => {
  const out = run([300, 200, 100]);
  assert.deepEqual(out.map((o) => o.price), [300, 200, 100]);
  assert.ok(out.every((o) => !o.hidden));
});

test('çakışan etiketler en az aralık kadar ayrılır, sıra korunur', () => {
  const out = run([100, 100, 100]);
  assert.deepEqual(out.map((o) => o.price), [100, 70, 40]);
  const prices = out.map((o) => o.price);
  for (let i = 1; i < prices.length; i++) assert.ok(prices[i - 1] - prices[i] >= 30);
});

test('yukarı gevşetme: üstteki etiket aslından yukarı kaydırılmaz', () => {
  const out = run([100, 95]);
  assert.equal(out[0].price, 100);
  assert.equal(out[1].price, 70);
});

test('çok kayan etiket gizlenir (şekil kalır, yazı çizilmez)', () => {
  const out = run([100, 100, 100, 100, 100]); // 5. etiket 120 birim kayar > 95
  assert.equal(out[4].hidden, true);
  assert.equal(out[0].hidden, false);
});

test('grafik üstündeki mevcut etiket (blocker) itilir, sabit kalır', () => {
  const out = run([105], { blockers: [100] });
  assert.equal(out[0].price, 130); // kendi tarafında (üstte) blocker+aralık konumuna çıkar
});

test('tek etiket ve boş girdi', () => {
  assert.deepEqual(run([42]).map((o) => o.price), [42]);
  assert.deepEqual(run([]), []);
});
