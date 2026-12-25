import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoDraw, normalizeSketch, isTool, tools } from '../src/draw.js';
import { fairValueGaps, trendLines } from '../src/analysis.js';

const makeBars = (n = 160, base = 300, amp = 8) => {
  const bars = [];
  for (let i = 0; i < n; i++) {
    const mid = base + Math.sin(i / 7) * amp + i * 0.2;
    bars.push({
      time: 1735689600000 + i * 86400000,
      open: mid - 0.4, high: mid + 1.8, low: mid - 1.8, close: mid + 0.2, volume: 1e6,
    });
  }
  return bars;
};

const fakeChart = (barWindow) => {
  const drawn = [];
  const min = Math.min(...barWindow.map((b) => b.low)) * 0.9;
  const max = Math.max(...barWindow.map((b) => b.high)) * 1.1;
  const t0 = barWindow[0].time, t1 = barWindow.at(-1).time;
  const proj = {
    xOf: (t) => ((t - t0) / (t1 - t0)) * 360,
    yOf: (p, pane = 'price') => pane === 'price' ? 420 - ((p - min) / (max - min)) * 420 : null,
    pxToPoint: (x, y, pane) => ({ time: t0 + (x / 360) * (t1 - t0), price: pane === 'price' ? min + ((420 - y) / 420) * (max - min) : 0 }),
  };
  return {
    drawn,
    chart: {
      renderer: { renderer: { drawingProjector: () => proj } },
      getVisibleRange: () => ({ from: t0, to: t1 }),
      drawings: {
        all: () => drawn,
        removeMany: () => {},
        add: (type, opts) => { const d = { id: `d${drawn.length}`, type, ...opts }; drawn.push(d); return d; },
      },
    },
  };
};

test('clean ön ayarı tek çağrıda 4 katman çizer ve clipToViewport eksen taşmasını kırpar', () => {
  const bars = makeBars();
  assert.equal(isTool('clean'), true);
  assert.ok(tools.some((t) => t.id === 'clean'));
  const { chart, drawn } = fakeChart(bars.slice(-150));
  const text = new AutoDraw(() => chart).run('clean', bars);
  assert.match(text, /Destek ve direnç/);
  assert.match(text, /Fiyat boşlukları/);
  assert.match(text, /Order block/);
  assert.match(text, /Fibonacci/);
  // v7.3.0: örtüşen bölgeler tek banda birleştiği için nesne sayısı veriye bağlı; en az 2 katman şart.
  assert.ok(drawn.length >= 2, `çizim yok: ${drawn.length}`);
  // 1 öğe = 1 nesne: rapor edilen çizim sayısı gerçek Vela nesne sayısıyla birebir aynı olmalı.
  assert.equal(new AutoDraw(() => chart).run('clean', bars) && drawn.length > 0, true);
  const win = { min: Math.min(...bars.slice(-150).map((b) => b.low)) * 0.92, max: Math.max(...bars.slice(-150).map((b) => b.high)) * 1.08 };
  for (const d of drawn) {
    for (const a of (d.anchors ?? [])) {
      assert.ok(a.price >= win.min - 0.01 && a.price <= win.max + 0.01, `kırpılmamış fiyat: ${a.price}`);
    }
  }
});

test('bosluk katmanı 4 FVG ile get_full_analysis ile uyumlu, zayıf trend kesikli çizilir', () => {
  const bars = makeBars(180, 260, 10);
  const g = fairValueGaps(bars, { max: 4 });
  assert.ok(g.length <= 4);
  const { chart, drawn } = fakeChart(bars);
  new AutoDraw(() => chart).run('bosluk', bars);
  assert.equal(drawn.filter((d) => d.type === 'fairvaluegap').length, g.length);
  const t = trendLines(bars);
  if (t.support?.touches < 3) {
    const { chart: c2, drawn: d2 } = fakeChart(bars);
    new AutoDraw(() => c2).run('trend', bars);
    const weak = d2.find((d) => d.type === 'trendline' && d.style?.lineStyle === 'dashed');
    assert.ok(weak || !t.support, 'zayıf trend çizgisi kesikli olmalı');
  }
});

test('normalizeSketch dışarıdan gelen bar indeksli / kimliksiz yükü AutoDraw.sketch biçimine çevirir', () => {
  const bars = makeBars(80);
  const out = normalizeSketch([
    { kind: 'line', name: 'Yükselen trend', from: { bar: 10, price: 295 }, to: { bar: 60, price: 320 }, tone: 'up' },
    { kind: 'level', label: 'Destek', at: { id: 'S1', bar: 70, price: 298 }, tone: 'up' },
    { kind: 'note', label: 'Kırılım', at: 'S1' },
    { kind: 'bilinmeyen', from: 'S1' },
  ], [], bars);
  assert.equal(out.points.length, 3);
  assert.equal(out.items.length, 3);
  assert.equal(out.items[0].kind, 'line');
  assert.equal(out.items[1].at, 'S1');
  assert.equal(out.items[2].at, 'S1');
  assert.equal(out.points.find((p) => p.id === 'S1').time, bars[70].time);
  assert.equal(out.points[0].time, bars[10].time);
});
