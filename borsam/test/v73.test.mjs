// Borsam v7.3.0 — TEK MOTOR (Vela native) + yıkıcı olmayan çizim + sıkı doğrulama regresyon testleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AutoDraw, normalizeSketch, mergeZoneBands, verifySameFrameObjects, paintVectorObject, computeScreenGeometry,
  velaTextOf, LABEL_POSITIONS, TOP_Z_INDEX,
} from '../src/draw.js';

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
  const undoLog = [];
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
      undo: () => { undoLog.push(Date.now()); const last = drawn.pop(); return last ?? null; },
    },
  };
  return { chart, drawn, undoLog, proj };
};

const ctxStub = () => ({
  save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, setTransform() {},
  clearRect() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {}, closePath() {},
  fillRect() {}, strokeRect() {}, setLineDash() {}, measureText: () => ({ width: 30 }),
  fillText() {}, strokeText() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)).fill(255) }),
  canvas: { width: 720, height: 840 }, _borsamDpr: 2,
});

test('v7.3.0 P0: time tabanlı zone VERİLEN iki fiyatı kullanır (335,75–337,25) — ±ATR genişletme yok', async () => {
  const bars = makeBars();
  const { chart, drawn } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const t1 = bars[60].time, t2 = bars[120].time;
  const norm = normalizeSketch([
    { kind: 'zone', label: 'Direnç bölgesi', from: { time: t1, price: 335.75 }, to: { time: t2, price: 337.25 } },
  ], [], bars);
  assert.equal(norm.skipped.length, 0, JSON.stringify(norm.skipped));
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  const box = drawn.find((d) => d.type === 'box');
  assert.ok(box, 'zone bir box olarak çizilmeli');
  const prices = box.anchors.map((a) => Number(a.price)).sort((a, b) => a - b);
  assert.deepEqual(prices.map((p) => +p.toFixed(2)), [335.75, 337.25]);
  assert.equal(drawn.length, 1, '1 öğe = 1 nesne (ayrı text nesnesi yok)');
  assert.equal(draw.lastSketch.drawn, 1);
  assert.equal(draw.lastSketch.ok, true);
});

test('v7.3.0 P0: zone low/high alanları ve tek fiyat davranışı', async () => {
  const bars = makeBars();
  const { chart, drawn } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const norm = normalizeSketch([{ kind: 'zone', low: 310, high: 314, from: { bar: 40, price: 312 }, label: 'Destek' }], [], bars);
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  const box = drawn.find((d) => d.type === 'box');
  const prices = box.anchors.map((a) => Number(a.price)).sort((a, b) => a - b);
  assert.deepEqual(prices.map((p) => +p.toFixed(2)), [310, 314]);
});

test('v7.3.0 P0: ham bar indeksi ve negatif barsBack çalışır; aralık dışı hata geçerli aralığı döndürür', async () => {
  const bars = makeBars();
  const norm = normalizeSketch([{ kind: 'level', at: { bar: 480, price: 320 } }], [], bars);
  assert.equal(norm.skipped.length, 1);
  assert.equal(norm.skipped[0].reason, 'out_of_range');
  assert.deepEqual(norm.skipped[0].validRange, [0, 159]);
  assert.equal(norm.skipped[0].barsAvailable, 160);
  assert.equal(norm.skipped[0].code, 'bar_out_of_range');

  // -5 ile de geriye gider (eskiden ileri sarıp out_of_range veriyordu)
  const rel = normalizeSketch([{ kind: 'level', at: 0, label: 'Son dibe göre' }], [], bars, { barsBack: -5 });
  assert.equal(rel.skipped.length, 0, JSON.stringify(rel.skipped));
  const pt = rel.points[0];
  assert.equal(pt.time, bars[bars.length - 6].time);

  // sayısal referans (from: 60) sessizce düşmez
  const raw = normalizeSketch([{ kind: 'line', from: 60, to: 120, label: 'Ham indeks' }], [], bars);
  assert.equal(raw.skipped.length, 0, JSON.stringify(raw.skipped));
  assert.equal(raw.items[0].from, 'B60');
});

test('v7.3.0 P2: labelPosition yalnız start|mid|end; geçersiz değer allowed listesiyle reddedilir ve geçerli değer Vela place üretir', () => {
  const bars = makeBars();
  const bad = normalizeSketch([{ kind: 'level', at: { bar: 20, price: 320 }, labelPosition: 'left' }], [], bars);
  assert.equal(bad.items.length, 0);
  assert.equal(bad.skipped[0].reason, 'invalid_enum');
  assert.deepEqual(bad.skipped[0].allowed, LABEL_POSITIONS);

  const ok = normalizeSketch([{ kind: 'level', at: { bar: 20, price: 320 }, labelPosition: 'end', label: 'Direnç' }], [], bars);
  assert.equal(ok.items[0].labelPosition, 'end');
  const vt = velaTextOf({ value: 'Direnç', color: '#f43f5e', hAlign: 'center', vAlign: 'bottom' }, 'end');
  assert.equal(vt.place, 'end');
  assert.equal(vt.side, 'above');

  // 'start' gerçekten farklı konum üretir (görsel no-op değil)
  const start = velaTextOf({ value: 'Direnç', hAlign: 'right' }, 'start');
  assert.equal(start.place, 'start');
});

test('v7.3.0 P1: 1 öğe = 1 Vela nesnesi + native etiket; native place/side taşınır', async () => {
  const bars = makeBars(120);
  const { chart, drawn } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const norm = normalizeSketch([
    { kind: 'line', from: { bar: 20, price: 300 }, to: { bar: 110, price: 320 }, label: 'Trend', labelPosition: 'start' },
    { kind: 'arrow', points: [{ bar: 30, price: 300 }, { bar: 60, price: 315 }], probability: 0.25, labelPosition: 'end' },
  ], [], bars);
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  assert.equal(drawn.length, 2, '2 öğe = 2 nesne (çift etiket/geometri yok)');
  assert.equal(drawn.filter((d) => d.type === 'text').length, 0);
  const line = drawn.find((d) => d.type === 'trendline');
  assert.ok(line.text && line.text.value === 'Trend');
  assert.equal(line.text.place, 'start');
  assert.ok(drawn.every((d) => d.zIndex === TOP_Z_INDEX));
  assert.equal(draw.lastSketch.drawn, draw.lastSketch.rendered);
  assert.equal(draw.lastSketch.drawn, 2);
});

test('v7.3.0 P1: yıkıcı olmayan yaşam döngüsü — append varsayılan, replace:true temizler, deleteByIds tek öğe siler', async () => {
  const bars = makeBars(120);
  const { chart, drawn } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const one = normalizeSketch([{ kind: 'level', at: { bar: 30, price: 310 }, label: 'Seviye 1' }], [], bars);
  await draw.sketch(one.items, one.points, bars, async () => {}, { instant: true });
  assert.equal(drawn.length, 1);
  const firstIds = [...draw.owned.ozel];

  const two = normalizeSketch([{ kind: 'level', at: { bar: 60, price: 320 }, label: 'Seviye 2' }], [], bars);
  await draw.sketch(two.items, two.points, bars, async () => {}, { instant: true });
  assert.equal(drawn.length, 2, 'append varsayılan: önceki çizim SİLİNMEZ');
  assert.deepEqual(draw.owned.ozel.slice(0, 1), firstIds);
  assert.equal(draw.lastSketch.appended, true);
  assert.equal(draw.lastSketch.replace, false);

  const listed = draw.listOwned();
  assert.equal(listed.count, 2);
  assert.ok(listed.drawings.every((d) => d.tool === 'ozel'));

  const del = draw.deleteByIds([firstIds[0]]);
  assert.equal(del.deletedCount, 1);
  assert.equal(drawn.length, 1);
  assert.equal(draw.listOwned().count, 1);

  const three = normalizeSketch([{ kind: 'level', at: { bar: 90, price: 330 }, label: 'Seviye 3' }], [], bars);
  await draw.sketch(three.items, three.points, bars, async () => {}, { instant: true, replace: true });
  assert.equal(drawn.length, 1, 'replace:true eski katmanı temizler');
  assert.equal(draw.lastSketch.replace, true);
});

test('v7.3.0 P1: level() tek nesne üretir (hline + native etiket)', () => {
  const bars = makeBars(80);
  const { chart, drawn } = fakeChart(bars);
  const draw = new AutoDraw(() => chart);
  draw.level(312.5, 'Direnç');
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0].type, 'hline');
  assert.equal(drawn[0].text?.value, 'Direnç');
});

test('v7.3.0 P1: destek bantları örtüşünce TEK kutuya birleşir (E2)', () => {
  const merged = mergeZoneBands([
    { side: 'support', low: 310, high: 313, touches: 3, from: 1, to: 9 },
    { side: 'support', low: 312, high: 315, touches: 2, from: 2, to: 9 },
    { side: 'resistance', low: 330, high: 333, touches: 4, from: 1, to: 9 },
  ]);
  assert.equal(merged.length, 2);
  const band = merged.find((z) => z.low === 310);
  assert.equal(band.high, 315);
  assert.equal(band.touches, 5);
});

test('v7.3.0 P1: katman metni extra.text ile offscreen geometri ve boyamada korunur', () => {
  const bars = makeBars(80);
  const { proj } = fakeChart(bars);
  const geom = computeScreenGeometry({
    type: 'text',
    anchors: [{ time: bars[40].time, price: 300 }],
    style: {},
    extra: { text: { value: 'YT', color: '#10b981', hAlign: 'center' } },
  }, proj, bars, { from: bars[0].time, to: bars.at(-1).time });
  assert.equal(geom.text?.value, 'YT');
  assert.ok(geom.bbox.w > 0 && geom.bbox.h > 0);
  const result = paintVectorObject(ctxStub(), geom);
  assert.ok(result.ops > 0, 'extra.text görülmezse 0 px raporlanırdı');
});

test('v7.3.0 P1: boş metinli note çizilmez ("Not" yazısı yok) ve paintVectorObject boş etikette 0 op döner', () => {
  const bars = makeBars(80);
  const norm = normalizeSketch([{ kind: 'note', at: { bar: 20, price: 310 } }], [], bars);
  assert.equal(norm.items.length, 0);
  assert.equal(norm.skipped[0].reason, 'missing_label');
  const geom = {
    type: 'text', pts: [{ x: 10, y: 10 }], rect: { width: 360, height: 420, top: 0 },
    style: {}, text: { value: '' }, extra: {},
  };
  const res = paintVectorObject(ctxStub(), geom);
  assert.equal(res.ops, 0);
});

test('v7.3.0 P1: verifySameFrameObjects — kısmi başarı ok:true, verified:false, failed sayılır', () => {
  const objects = [
    { velaId: 'a', kind: 'line', paintedOps: 3, pixelEstimate: 40, geometry: { inViewport: true, bbox: { x: 1, y: 1, w: 4, h: 4 } } },
    { velaId: 'b', kind: 'line', paintedOps: 3, pixelEstimate: 40, geometry: { inViewport: false, bbox: null } },
  ];
  const rep = verifySameFrameObjects(objects, { chart: null, ctx: null });
  assert.equal(rep.ok, true);
  assert.equal(rep.drawn, 1);
  assert.equal(rep.failed, 1);
  assert.equal(rep.verified, false);
  assert.equal(rep.verification.objectsFailed, 1);
});

test('v7.3.0 P0: doğrulama tuvali DOM\'a EKLENMEZ (tek görünür motor Vela)', () => {
  const bars = makeBars(60);
  const { chart } = fakeChart(bars);
  const appended = [];
  const removed = [];
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: () => ({ id: '', width: 0, height: 0, style: {}, setAttribute() {}, getContext: () => ctxStub(), remove() {} }),
    getElementById: (id) => (id === 'borsam-vector-canvas' ? { remove: () => removed.push(id) } : { append: (el) => appended.push(el) }),
  };
  try {
    const draw = new AutoDraw(() => chart);
    const ctx = draw._ensureVectorCanvas(360, 420);
    assert.ok(ctx, 'offscreen ctx üretilmeli');
    assert.equal(appended.length, 0, 'hiçbir tuval DOM\'a eklenmemeli');
    assert.ok(removed.includes('borsam-vector-canvas'), 'eski görünür katman temizlenmeli');
  } finally {
    globalThis.document = prevDoc;
  }
});
