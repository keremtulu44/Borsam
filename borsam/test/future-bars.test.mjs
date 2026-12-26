// Gelecek bar projeksiyonu (v7.5.2): çizim x ekseninde son mumun ilerisine gidebilmeli
// (senaryo oku / uzatma çizgisi), ama uzak indeksler hâlâ out_of_range kalmalı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AutoDraw, normalizeSketch, pointToScreen, createLinearProjector, FUTURE_BARS_MAX,
} from '../src/draw.js';
import { barSpanMs } from '../src/analysis.js';

const DAY = 86_400_000;
const T0 = 1735689600000;
const makeBars = (n = 160, base = 300) => {
  const bars = [];
  for (let i = 0; i < n; i++) {
    const mid = base + Math.sin(i / 7) * 6 + i * 0.15;
    bars.push({ time: T0 + i * DAY, open: mid - 0.5, high: mid + 1.6, low: mid - 1.6, close: mid + 0.2, volume: 1e6 });
  }
  return bars;
};

const fakeChart = (bars) => {
  const drawn = [];
  const min = Math.min(...bars.map((b) => b.low)) * 0.8;
  const max = Math.max(...bars.map((b) => b.high)) * 1.2;
  const t0 = bars[0].time, t1 = bars.at(-1).time;
  const proj = {
    xOf: (t) => ((t - t0) / (t1 - t0)) * 360,
    yOf: (p, pane = 'price') => (pane === 'price' ? 420 - ((p - min) / (max - min)) * 420 : null),
    pxToPoint: (x, y, pane) => ({ time: t0 + (x / 360) * (t1 - t0), price: pane === 'price' ? min + ((420 - y) / 420) * (max - min) : 0 }),
    width: 360,
    height: 420,
    paneRect: () => ({ top: 0, height: 420 }),
  };
  let seq = 0;
  const chart = {
    renderer: { renderer: { drawingProjector: () => proj } },
    getVisibleRange: () => ({ from: t0, to: t1 }),
    drawings: {
      all: () => drawn,
      add: (type, opts) => { const d = { id: `d${++seq}`, type, ...opts }; drawn.push(d); return d; },
      remove: (id) => { const i = drawn.findIndex((x) => x.id === id); if (i >= 0) drawn.splice(i, 1); },
      removeMany: (ids) => { for (const id of ids) { const i = drawn.findIndex((x) => x.id === id); if (i >= 0) drawn.splice(i, 1); } },
      update: (id, patch) => { const d = drawn.find((x) => x.id === id); if (d) Object.assign(d, patch); },
      clear: () => { drawn.length = 0; },
      undo: () => drawn.pop() ?? null,
    },
  };
  return { chart, drawn, proj };
};

test('gelecek bar indeksi: normalizeSketch son mumun ilerisine ekstrapole eder', () => {
  const bars = makeBars();
  const norm = normalizeSketch([
    { kind: 'line', from: { bar: 150, price: 310 }, to: { bar: 175, price: 335 }, label: 'Uzatma' },
  ], [], bars);
  assert.equal(norm.skipped.length, 0, JSON.stringify(norm.skipped));
  assert.equal(norm.items.length, 1);
  const future = norm.points.find((p) => p.future);
  assert.ok(future, 'gelecek nokta future:true işaretlenmeli');
  assert.equal(future.time, bars.at(-1).time + 16 * barSpanMs(bars), '175 indeksi son bardan 16 bar ileriye ekstrapole edilmeli');
  assert.ok(future.time > bars.at(-1).time);
});

test('sınır: serinin ~%25\'i kadar gelecek kabul, ötesi hâlâ out_of_range (validRange korunur)', () => {
  const bars = makeBars(); // 160 bar -> gelecek payı 40
  assert.equal(FUTURE_BARS_MAX, 120);
  const edge = normalizeSketch([{ kind: 'level', at: { bar: 159 + 40, price: 320 }, label: 'Kenar' }], [], bars);
  assert.equal(edge.skipped.length, 0, JSON.stringify(edge.skipped));
  const far = normalizeSketch([{ kind: 'level', at: { bar: 480, price: 320 } }], [], bars);
  assert.equal(far.skipped.length, 1);
  assert.equal(far.skipped[0].reason, 'out_of_range');
  assert.deepEqual(far.skipped[0].validRange, [0, 159]);
  assert.equal(far.skipped[0].futureBarsMax, 40);
});

test('pointToScreen: {bar} gelecek indeksi son barın sağına düşer', () => {
  const bars = makeBars();
  const proj = createLinearProjector(bars, null, { width: 360, height: 420 });
  const last = pointToScreen({ bar: 159, price: 320 }, proj, bars, null);
  const fut = pointToScreen({ bar: 175, price: 320 }, proj, bars, null);
  assert.ok(last && fut);
  assert.ok(fut.x > last.x, `gelecek x (${fut.x}) son bar x'inden (${last.x}) büyük olmalı`);
  assert.equal(fut.time, bars.at(-1).time + 16 * DAY);
});

test('AutoDraw.sketch: gelecek uçlu çizgi son mumun ilerisine çizilir', async () => {
  const bars = makeBars();
  const { chart, drawn } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const norm = normalizeSketch([
    { kind: 'arrow', from: { bar: 150, price: 310 }, to: { bar: 175, price: 335 }, label: 'Hedef' },
  ], [], bars);
  assert.equal(norm.skipped.length, 0, JSON.stringify(norm.skipped));
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  assert.ok(drawn.length >= 1, 'ok çizilmeli');
  const arrow = drawn.find((d) => d.type === 'arrow');
  assert.ok(arrow, 'arrow nesnesi olmalı');
  assert.ok(arrow.anchors[1].time > bars.at(-1).time, 'ok ucu son mumun ilerisinde olmalı');
});

test('senaryo oku: görünür alan sağında boşluk olmasa da hedef geriye dönemez', async () => {
  const bars = makeBars();
  const { chart, drawn } = fakeChart(bars); // getVisibleRange son mumda bitiyor (sağ boşluk yok)
  const draw = new AutoDraw(() => chart);
  const norm = normalizeSketch([
    { kind: 'scenario', to: { bar: 159, price: 340 }, label: 'Boğa yolu' },
  ], [], bars);
  assert.equal(norm.skipped.length, 0, JSON.stringify(norm.skipped));
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  const arrow = drawn.find((d) => d.type === 'arrow');
  assert.ok(arrow, 'senaryo oku çizilmeli');
  assert.ok(arrow.anchors[1].time > bars.at(-1).time,
    `hedef zamanı son mumun ilerisinde olmalı (gelen: ${arrow.anchors[1].time}, son bar: ${bars.at(-1).time})`);
});
