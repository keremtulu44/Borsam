import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoDraw } from '../src/draw.js';
import { structure } from '../src/analysis.js';

// Vela qfe() projektörünün davranışı: paneId verilmezse pxToPoint.price === 0 döner
// (src: @luxalgo/vela -> qfe: `let a=t(i); return {price: a ? yToPrice(...) : 0}`).
const velaProjector = (bars, { width = 360, height = 420 } = {}) => {
  const min = 270, max = 330, t0 = bars[0].time, t1 = bars.at(-1).time;
  const pane = (id) => (id === 'price' ? { scale: (max - min) / height, bounds: { top: 0, height } } : null);
  return {
    width, height,
    xOf: (t) => ((t - t0) / (t1 - t0)) * width,
    yOf: (price, paneId = 'price') => {
      const p = pane(paneId);
      return p ? height - ((price - min) / (max - min)) * height : null;
    },
    pxToPoint: (x, y, paneId) => {
      const p = pane(paneId);
      return { time: t0 + (x / width) * (t1 - t0), price: p ? min + ((height - y) / height) * (max - min) : 0 };
    },
  };
};

test('yapi etiketleri Vela projektöründe fiyat 0 yerine gerçek yapı seviyelerine yerleşir', () => {
  const bars = [];
  for (let i = 0; i < 160; i++) {
    const mid = 300 + Math.sin(i / 7) * 8;
    const time = 1735689600000 + i * 86400000;
    bars.push({ time, open: mid - 0.4, high: mid + 1.8, low: mid - 1.8, close: mid + 0.2, volume: 1e6 });
  }
  const st = structure(bars);
  assert.ok(st.points.length >= 4, 'test için yeterli yapı noktası üretilmeli');

  const drawn = [];
  const chart = {
    renderer: { renderer: { drawingProjector: () => velaProjector(bars) } },
    getVisibleRange: () => ({ from: bars[0].time, to: bars.at(-1).time }),
    drawings: {
      all: () => drawn,
      removeMany: () => {},
      add: (type, opts) => { const d = { id: `d${drawn.length}`, type, ...opts }; drawn.push(d); return d; },
    },
  };
  const text = new AutoDraw(() => chart).run('yapi', bars);

  assert.match(text, /YT: yükselen tepe/);
  const labels = drawn.filter((d) => d.type === 'text');
  assert.ok(labels.length >= 4, `etiket çizilmedi: ${labels.length}`);
  const pivots = st.points.slice(-10).map((p) => p.price);
  for (const l of labels) {
    const price = l.anchors[0].price;
    assert.ok(price > 250 && price < 350, `etiket fiyat dışına kaçtı: ${price}`);
    assert.ok(pivots.some((p) => Math.abs(p - price) < 8), `etiket yapı noktasından uzak: ${price}`);
    assert.match(l.text.value, /^(YT|YD|AT|AD)$/);
  }
});
