// DRAW-01 (v7.4.0): çizim araçlarının GÖRSEL doğrulaması.
// Sadece "ops sayısı" değil; gerçek Canvas2D (@napi-rs/canvas) üzerine çizip
// piksel ölçer: boyanan piksel, etiket metni parlaklığı, WCAG kontrastı, renk ailesi.
// Üretilen PNG'ler borsam/artifacts/ altına yazılır (gözle de bakılabilir).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

// v7.5.2 temizliği: @napi-rs/canvas native bir pakettir; kurulu değilse test dosyası
// import aşamasında çökmesin — görsel testler `skip` olarak raporlansın (mantık testleri koşmaya devam eder).
let createCanvas = null;
try {
  ({ createCanvas } = await import('@napi-rs/canvas'));
} catch { createCanvas = null; }
const canvasTest = (name, fn) => (createCanvas
  ? test(name, fn)
  : test(name, { skip: '@napi-rs/canvas kurulu değil (npm install yapılmadı)' }, fn));
import { paintVectorObject, contrastRatio, readableTextColor, UP, DOWN, AMBER, TREND_C, PAT_C } from '../src/draw.js';

const W = 560, H = 340;
const ART = new URL('../artifacts/', import.meta.url);
mkdirSync(ART, { recursive: true });

const BG = '#0b0f16';
const rect = { top: 0, width: W, height: H };

function blank() {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  // Hafif ızgara (gerçek grafik zemini gibi) — etiketlerin üstünde okunurluk sınanır.
  ctx.strokeStyle = 'rgba(148,163,184,0.10)';
  ctx.lineWidth = 1;
  for (let y = 20; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  for (let x = 40; x < W; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  return { canvas, ctx };
}

function pixels(ctx) {
  return ctx.getImageData(0, 0, W, H).data;
}

/** Arka plandan farklı (boyanmış) piksel sayısı. */
function paintedCount(ctx) {
  const d = pixels(ctx);
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (Math.abs(d[i] - 11) > 6 || Math.abs(d[i + 1] - 15) > 6 || Math.abs(d[i + 2] - 22) > 6) n++;
  }
  return n;
}

/** Çok parlak (yazı) piksel sayısı — etiket metni gerçekten boyandı mı? */
function brightTextPixels(ctx) {
  const d = pixels(ctx);
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const lum = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    if (lum > 0.40) n++;
  }
  return n;
}

/** Belirli bir renk ailesine yakın piksel sayısı (hue/ton eşleşmesi). */
function huePixels(ctx, hex, tol = 52) {
  const h = hex.replace('#', '');
  const tr = parseInt(h.slice(0, 2), 16), tg = parseInt(h.slice(2, 4), 16), tb = parseInt(h.slice(4, 6), 16);
  const d = pixels(ctx);
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (Math.abs(d[i] - tr) <= tol && Math.abs(d[i + 1] - tg) <= tol && Math.abs(d[i + 2] - tb) <= tol) n++;
  }
  return n;
}

const save = (name, canvas) => {
  const file = new URL(`${name}.png`, ART);
  writeFileSync(file, canvas.toBuffer('image/png'));
  return file.pathname;
};

const cases = {
  zone: {
    geom: {
      type: 'box',
      pts: [{ x: 120, y: 120 }, { x: 430, y: 175 }],
      rect, style: { lineColor: UP },
      text: { value: 'Destek 313,75–316,79', color: UP, hAlign: 'center' }, extra: {},
    },
    family: UP,
  },
  level: {
    geom: {
      type: 'hline',
      pts: [{ x: 40, y: 210, price: 305.5 }],
      rect, style: { lineColor: AMBER },
      text: { value: 'Seviye 305,50', color: AMBER }, extra: {},
    },
    family: AMBER,
  },
  trend: {
    geom: {
      type: 'trendline',
      pts: [{ x: 80, y: 260 }, { x: 470, y: 150 }],
      rect, style: { lineColor: TREND_C, extendRight: true, arrowRight: true },
      text: { value: 'Trend', color: TREND_C }, extra: { labelPosition: 'end' },
    },
    family: TREND_C,
  },
  arrow: {
    geom: {
      type: 'arrow',
      pts: [{ x: 100, y: 270 }, { x: 430, y: 110 }],
      rect, style: { lineColor: UP, lineStyle: 'dashed' },
      text: { value: 'Hedef %25', color: UP }, extra: { labelPosition: 'end' },
    },
    family: UP,
  },
  channel: {
    geom: {
      type: 'parallelchannel',
      pts: [{ x: 90, y: 250 }, { x: 460, y: 120 }, { x: 275, y: 205 }],
      rect, style: { lineColor: PAT_C },
      text: { value: 'Kanal', color: PAT_C }, extra: {},
    },
    family: PAT_C,
  },
  fib: {
    geom: {
      type: 'fibretracement',
      pts: [{ x: 120, y: 100 }, { x: 440, y: 280 }],
      rect, style: {}, text: null, extra: {},
    },
    family: '#eab308',
  },
  scenario: {
    geom: {
      type: 'position',
      pts: [{ x: 200, y: 190, price: 305 }, { x: 300, y: 240, price: 296 }, { x: 460, y: 120, price: 325 }],
      rect, style: {}, text: { value: 'Senaryo', color: DOWN }, extra: {},
    },
    family: UP,
  },
  path: {
    geom: {
      type: 'polyline',
      pts: [{ x: 100, y: 250 }, { x: 200, y: 180 }, { x: 300, y: 220 }, { x: 420, y: 140 }],
      rect, style: { lineColor: DOWN },
      text: { value: 'Yol', color: DOWN }, extra: {},
    },
    family: DOWN,
  },
  note: {
    geom: {
      type: 'note',
      pts: [{ x: 300, y: 190 }],
      rect, style: { lineColor: AMBER },
      text: { value: 'Hacim teyidi zayıf', color: AMBER }, extra: {},
    },
    family: AMBER,
  },
};

for (const [name, spec] of Object.entries(cases)) {
  canvasTest(`DRAW-01/${name}: gerçek canvas üzerinde görünür, renkli ve okunaklı`, () => {
    const { canvas, ctx } = blank();
    const before = paintedCount(ctx);
    const res = paintVectorObject(ctx, spec.geom);
    assert.ok(res.ops > 0, `${name}: çizim işlemi üretmedi`);
    const after = paintedCount(ctx);
    assert.ok(after - before > 220, `${name}: boyanan piksel çok az (${after - before})`);
    const hue = huePixels(ctx, spec.family);
    assert.ok(hue > 40, `${name}: beklenen renk ailesi (${spec.family}) ekranda yok (${hue} px)`);
    // Etiket metni: parlak piksel yoksa yazı görünmüyor demektir.
    assert.ok(brightTextPixels(ctx) > 40, `${name}: etiket metni okunur parlaklıkta değil`);
    save(`draw-${name}`, canvas);
  });
}

canvasTest('DRAW-01/kontrast: tüm aile renkleri koyu zeminde WCAG AA (≥4.5) metin üretir', () => {
  for (const c of [UP, DOWN, AMBER, TREND_C, PAT_C]) {
    const fg = readableTextColor(c);
    const ratio = contrastRatio(fg, BG);
    assert.ok(ratio >= 4.5, `${c} için kontrast ${ratio.toFixed(2)} < 4.5 (fg ${fg})`);
  }
});

canvasTest('DRAW-01/kompozit: tüm araçlar aynı karede üst üste geldiğinde etiketler hâlâ okunur', () => {
  const { canvas, ctx } = blank();
  for (const spec of Object.values(cases)) paintVectorObject(ctx, spec.geom);
  const painted = paintedCount(ctx);
  assert.ok(painted > 4000, `kompozit boyama yetersiz (${painted})`);
  assert.ok(brightTextPixels(ctx) > 700, 'kompozit etiket metni yetersiz');
  // Destek ve direnç aileleri aynı karede ayırt edilebilir olmalı.
  assert.ok(huePixels(ctx, UP) > 200, 'destek/yeşil ailesi kayboldu');
  assert.ok(huePixels(ctx, DOWN) > 100, 'direnç/kırmızı ailesi kayboldu');
  save('draw-all', canvas);
});
