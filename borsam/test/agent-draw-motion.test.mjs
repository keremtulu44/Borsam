// 02.01.2027 — MCP/ajan çizimleri artık anında değil, şık bir büyüme animasyonuyla belirir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoDraw, normalizeSketch } from '../src/draw.js';

const DAY = 86_400_000;
const T0 = 1735689600000;
const makeBars = (n = 160, base = 300) => Array.from({ length: n }, (_, i) => {
  const mid = base + Math.sin(i / 7) * 6 + i * 0.15;
  return { time: T0 + i * DAY, open: mid - 0.5, high: mid + 1.6, low: mid - 1.6, close: mid + 0.2, volume: 1e6 };
});

// Her update çağrısını (anchors dahil) kaydeden sahte grafik.
const fakeChart = (bars) => {
  const drawn = [];
  const anchorWrites = [];
  const min = Math.min(...bars.map((b) => b.low)) * 0.8;
  const max = Math.max(...bars.map((b) => b.high)) * 1.2;
  const t0 = bars[0].time, t1 = bars.at(-1).time;
  const proj = {
    xOf: (t) => ((t - t0) / (t1 - t0)) * 360,
    yOf: (p, pane = 'price') => (pane === 'price' ? 420 - ((p - min) / (max - min)) * 420 : null),
    pxToPoint: (x, y, pane) => ({ time: t0 + (x / 360) * (t1 - t0), price: pane === 'price' ? min + ((420 - y) / 420) * (max - min) : 0 }),
    width: 360, height: 420, paneRect: () => ({ top: 0, height: 420 }),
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
      update: (id, patch) => {
        const d = drawn.find((x) => x.id === id);
        if (patch.anchors) anchorWrites.push({ id, anchors: patch.anchors.map((a) => ({ ...a })) });
        if (d) Object.assign(d, patch);
      },
      clear: () => { drawn.length = 0; },
      undo: () => drawn.pop() ?? null,
    },
  };
  return { chart, drawn, anchorWrites };
};

const zoneItem = (bars) => normalizeSketch([
  { kind: 'zone', label: 'Direnç bölgesi', from: { time: bars[60].time, price: 335.75 }, to: { time: bars[120].time, price: 337.25 } },
], [], bars);

test('animasyonlu çizim: şekil önce çöker, sonra hedef uçlara büyür', async () => {
  const bars = makeBars();
  const { chart, drawn, anchorWrites } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const norm = zoneItem(bars);
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: false });

  const box = drawn.find((d) => d.type === 'box');
  assert.ok(box, 'zone bir box olarak çizilmeli');
  const mine = anchorWrites.filter((w) => w.id === box.id);
  assert.ok(mine.length >= 3, `ara kareler yazılmalı (yazım: ${mine.length})`);
  const first = mine[0].anchors;
  assert.equal(first[0].price, first[1].price, 'ilk kare tek noktada (çökmüş) olmalı');
  const last = mine.at(-1).anchors;
  const prices = last.map((a) => +a.price.toFixed(2)).sort((a, b) => a - b);
  assert.deepEqual(prices, [335.75, 337.25], 'son kare tam hedef fiyatlarda olmalı');
});

test('instant çizim: ara kare yazılmaz, şekil doğrudan hedefte eklenir', async () => {
  const bars = makeBars();
  const { chart, drawn, anchorWrites } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const norm = zoneItem(bars);
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  assert.equal(anchorWrites.length, 0, 'instant modda anchor güncellemesi olmamalı');
  assert.equal(drawn.filter((d) => d.type === 'box').length, 1);
});

test('imleçli çizim: hooks.cursor verilince imleç şekli sürükler, ara kare büyütmesi yapılmaz', async () => {
  const bars = makeBars();
  const { chart, drawn, anchorWrites } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const calls = [];
  const cursor = {
    calm: false,
    clear() {},
    async moveTo() { calls.push('moveTo'); return true; },
    async dragShape() { calls.push('dragShape'); return true; },
    async scan() { calls.push('scan'); },
  };
  const norm = zoneItem(bars);
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: false, cursor });
  assert.ok(calls.includes('dragShape') || calls.includes('moveTo'), 'imleç kullanılmalı');
  const boxId = drawn.find((d) => d.type === 'box')?.id;
  const collapsed = anchorWrites.filter((w) => w.id === boxId && w.anchors.length >= 2 && w.anchors.every((p) => p.price === w.anchors[0].price));
  assert.equal(collapsed.length, 0, 'imleçli yolda çökmüş ara kare (büyütme) yazılmamalı');
});
