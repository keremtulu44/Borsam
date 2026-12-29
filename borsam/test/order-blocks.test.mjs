// Order block (OB) denetimi: bölge, yön, geçersiz kılma ve layer çıktısı.
// Ajanın "orderblock" katmanıyla ne çizdiğinin sessizce bozulmamasını sağlar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { orderBlocks } from '../src/analysis.js';
import { OB_UP, OB_DOWN, FVG_UP, FVG_DOWN, UP, DOWN, PAT_C, TREND_C, AMBER } from '../src/draw.js';

const series = (steps) => {
  let t = 1700000000000;
  const bars = [];
  for (const [o, h, l, c] of steps) {
    bars.push({ time: t, open: o, high: h, low: l, close: c, volume: 1000 });
    t += 86400000;
  }
  return bars;
};

function bullishScenario() {
  let p = 100;
  const steps = [];
  for (let i = 0; i < 20; i += 1) { steps.push([p, p + 1, p - 0.5, p + 0.8]); p += 1; }
  steps.push([p, p + 1.0, p - 0.3, p + 0.2]); p += 0.2;                 // tepe (pivot high)
  for (let i = 0; i < 5; i += 1) { steps.push([p, p + 0.2, p - 0.8, p - 0.9]); p -= 0.9; } // geri çekilme
  const [, redHigh, redLow] = steps.at(-1);                             // son kırmızı mum = OB
  for (let i = 0; i < 8; i += 1) { steps.push([p, p + 1.4, p - 0.2, p + 1.2]); p += 1.2; } // kırılım
  return { bars: series(steps), redBar: { low: redLow, high: redHigh } };
}

test('OB: yukarı kırılımda son kırmızı mum alım bloğu olarak bulunur', () => {
  const { bars, redBar } = bullishScenario();
  const ob = orderBlocks(bars, { perSide: 2 });
  const bull = ob.filter((o) => o.up);
  assert.equal(bull.length, 1, 'tam bir alım bloğu beklenir');
  assert.equal(Number(bull[0].low.toFixed(2)), Number(redBar.low.toFixed(2)));
  assert.equal(Number(bull[0].high.toFixed(2)), Number(redBar.high.toFixed(2)));
  assert.ok(bull[0].at > 0, 'bölge merkezi hesaplanmalı');
  assert.ok(bull[0].time > 0, 'bölge zamanı gerçek bir bara bağlı olmalı');
});

test('OB: bölge altına kapanış bloğu geçersiz kılar (alım bloğu artık çizilmez)', () => {
  const { bars, redBar } = bullishScenario();
  const lowBar = redBar.low;
  const dropped = [...bars];
  for (let i = 0; i < 4; i += 1) {
    dropped.push({ time: bars.at(-1).time + (i + 1) * 86400000, open: lowBar + 2, high: lowBar + 2.1, low: lowBar - 1.5, close: lowBar - 1.2, volume: 1 });
  }
  const bull = orderBlocks(dropped, { perSide: 2 }).filter((o) => o.up);
  assert.equal(bull.length, 0, 'fiyat bölgenin altına kapandıysa blok geçersiz');
});

test('OB: aşağı kırılımda son yeşil mum satış bloğu olur', () => {
  let p = 120;
  const steps = [];
  for (let i = 0; i < 20; i += 1) { steps.push([p, p + 0.5, p - 1, p - 0.8]); p -= 1; }
  steps.push([p, p + 0.3, p - 1.0, p - 0.2]); p -= 0.2;                 // dip (pivot low)
  for (let i = 0; i < 5; i += 1) { steps.push([p, p + 0.9, p - 0.2, p + 0.8]); p += 0.8; }
  const [, greenHigh, greenLow] = steps.at(-1);                         // son yeşil mum = OB
  for (let i = 0; i < 8; i += 1) { steps.push([p, p + 0.2, p - 1.2, p - 1.1]); p -= 1.1; }
  const bear = orderBlocks(series(steps), { perSide: 2 }).filter((o) => !o.up);
  assert.equal(bear.length, 1, 'tam bir satış bloğu beklenir');
  assert.equal(Number(bear[0].low.toFixed(2)), Number(greenLow.toFixed(2)));
  assert.equal(Number(bear[0].high.toFixed(2)), Number(greenHigh.toFixed(2)));
});

test('OB: yetersiz veride sessizce uydurmaz', () => {
  assert.deepEqual(orderBlocks([], { perSide: 2 }), []);
  assert.deepEqual(orderBlocks(series([[1, 1, 1, 1]]), { perSide: 2 }), []);
});

test('grafik paleti: OB/FVG renkleri mat ve birbirinden ayırt edilebilir', () => {
  const palette = [OB_UP, OB_DOWN, FVG_UP, FVG_DOWN, UP, DOWN, PAT_C, TREND_C, AMBER];
  for (const color of palette) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    assert.ok(/^#[0-9a-f]{6}$/i.test(color), `geçersiz renk: ${color}`);
    assert.ok(max <= 230, `neon kanal kaldı: ${color} (max ${max})`);
    assert.ok(max - min >= 20, `renk neredeyse gri: ${color}`);
  }
  assert.equal(new Set(palette).size, palette.length, 'renkler tekrar ediyor');
});
