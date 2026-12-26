// Borsam v7.2.0 Uygulama Tarafı P0 Diyagonal Çizim, Ekran Koordinat Dönüşümü, Aynı Kare Piksel Doğrulama ve P1/Audit testleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AutoDraw, TOP_Z_INDEX, pointToScreen, computeScreenGeometry, clipSegmentToRect,
  createLinearProjector, verifySameFrameObjects, normalizeSketch,
} from '../src/draw.js';
import * as A from '../src/analysis.js';
import { computeFreshness, bistStatus } from '../src/market-status.js';
import { DrawCursor } from '../src/cursor.js';

function makeSeries(n = 180, { downtrend = false, weekendGap = false } = {}) {
  const bars = [];
  // Cuma 2026-12-18 18:00 UTC başlangıçlı, istenirse hafta sonu (72 saat) atlayan günlük seri
  let t = Date.UTC(2026, 10, 1, 7, 0, 0);
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      if (weekendGap) {
        const d = new Date(t).getUTCDay();
        t += (d === 5 ? 3 : 1) * 86_400_000; // Cuma -> Pazartesi 72 saat boşluk!
      } else {
        t += 86_400_000;
      }
    }
    const base = downtrend ? 320 - i * 0.35 + Math.sin(i / 6) * 8 : 120 + i * 0.1 + Math.sin(i / 6) * 10;
    const open = +(base - 0.6).toFixed(2);
    const close = +(base + 0.4).toFixed(2);
    bars.push({
      time: t,
      open,
      high: +(Math.max(open, close) + 1.5).toFixed(2),
      low: +(Math.min(open, close) - 1.5).toFixed(2),
      close,
      volume: 100_000 + (i % 4) * 25_000,
    });
  }
  return bars;
}

function makeFakeChart(bars = null) {
  const store = [];
  let seq = 1;
  const span = bars?.length ? Math.max(86_400_000, A.barSpanMs(bars, 'D')) : 86_400_000;
  const from = bars?.length ? bars[0].time : Date.UTC(2026, 10, 1, 7, 0, 0);
  const to = bars?.length ? bars.at(-1).time + 4 * span : Date.UTC(2026, 11, 15, 7, 0, 0);
  return {
    drawings: {
      all: () => store,
      add: (type, opts) => { const d = { id: `d${seq++}`, type, ...opts }; store.push(d); return d; },
      update: (id, patch) => { const d = store.find((x) => x.id === id); if (d) Object.assign(d, patch); return d; },
      removeMany: (ids) => { const rm = new Set(ids); for (let i = store.length - 1; i >= 0; i--) if (rm.has(store[i].id)) store.splice(i, 1); },
      clear: () => { store.length = 0; },
    },
    getVisibleRange: () => ({ from, to }),
  };
}

function makeFakeCtx({ blank = false } = {}) {
  return {
    canvas: { width: 360, height: 420, clientWidth: 360 },
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, setLineDash() {},
    moveTo() {}, lineTo() {}, stroke() {}, fill() {}, closePath() {}, fillRect() {}, strokeRect() {},
    arc() {}, fillText() {}, setTransform() {},
    measureText: (s) => ({ width: String(s).length * 6 }),
    getImageData: (x, y, w, h) => {
      const len = Math.max(1, Math.round(w) * Math.round(h) * 4);
      const data = new Uint8ClampedArray(len);
      if (!blank) for (let i = 3; i < len; i += 4) data[i] = 255; // boyanmış piksel
      return { data, width: w, height: h };
    },
  };
}

test('P0: pointToScreen (bar→x, price→y) ve computeScreenGeometry diyagonal tüm geometrileri görünür ekrana çevirir', () => {
  const bars = makeSeries(120);
  const view = { from: bars[20].time, to: bars[115].time };
  const proj = createLinearProjector(bars, view, { width: 360, height: 420 });
  const p1 = pointToScreen({ bar: 40, price: bars[40].close - 1 }, proj, bars, view);
  const p2 = pointToScreen({ bar: 100, price: bars[40].close + 5 }, proj, bars, view);
  assert.ok(p1 && p2);
  assert.ok(Number.isFinite(p1.x) && Number.isFinite(p1.y) && p1.inViewport);
  assert.ok(Number.isFinite(p2.x) && Number.isFinite(p2.y) && p2.inViewport);
  assert.ok(p2.x > p1.x, 'bar→x artan yönde olmalı');
  assert.ok(p2.y < p1.y, 'yüksek fiyat daha küçük y olmalı');

  // Diyagonal kırpma: ekran dışına taşan doğru parçası görünür dikdörtgene kırpılır
  const clipped = clipSegmentToRect(-50, 10, 450, 400, { left: 0, top: 0, width: 360, height: 420 });
  assert.ok(clipped && clipped.x1 >= 0 && clipped.x2 <= 360 && clipped.y1 >= 0 && clipped.y2 <= 420);

  const geom = computeScreenGeometry({
    type: 'arrow',
    anchors: [{ time: bars[40].time, price: bars[40].close }, { time: bars[100].time, price: bars[100].high }],
    style: { lineColor: '#10b981', arrowRight: true },
  }, proj, bars, view);
  assert.equal(geom.inViewport, true);
  assert.ok(geom.bbox.w > 0 && geom.bbox.h > 0);
});

test('P0: AutoDraw.sketch — arrow (zIndex:10000 + arrowRight:true), line, channel, fib, scenario(SON), path(2pt), note hepsi aynı karede doğrulanır', async () => {
  const bars = makeSeries(120);
  const chart = makeFakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const ctx = makeFakeCtx({ blank: false });
  draw._ensureVectorCanvas = () => ctx;
  draw._overlayCanvas = { width: 360, height: 420 };

  const pts = [
    { id: 'P1', bar: 25, price: bars[25].low },
    { id: 'P2', bar: 95, price: bars[95].high },
    { id: 'P3', bar: 60, price: bars[60].close },
    { id: 'P4', bar: 60, price: bars[60].high },
    { id: 'P5', bar: 40, price: bars[40].close },
    { id: 'P6', bar: 80, price: bars[80].close },
  ];
  const items = [
    { kind: 'line', from: 'P1', to: 'P2', label: 'Diyagonal Trend' },
    { kind: 'arrow', from: 'P5', to: 'P6', color: '#10b981', dashed: true, probability: 25, labelPosition: 'end' },
    { kind: 'channel', from: 'P1', to: 'P2', through: 'P4', label: 'Kanal' },
    { kind: 'fib', from: 'P1', to: 'P2', label: 'Fib' },
    { kind: 'scenario', to: 'SON', color: '#38bdf8', label: 'Hedef' },
    { kind: 'path', points: ['P5', 'P6'], label: 'Yol' },
    { kind: 'note', label: '' }, // v7.3.0: boş not artık anlamsız "Not" yazısı üretmez, açık hatayla reddedilir!
  ];
  const norm = normalizeSketch(items, pts, bars);
  assert.equal(norm.skipped.length, 1, JSON.stringify(norm.skipped));
  assert.equal(norm.skipped[0].reason, 'missing_label');
  const said = await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  assert.equal(said.length, 6, `çizim özetleri eksik: ${said.join(' | ')}`);
  assert.equal(draw.lastSketch.verified, true);
  assert.equal(draw.lastSketch.drawn, draw.lastSketch.rendered);
  assert.equal(draw.lastSketch.drawn, 6, '1 öğe = 1 nesne: 6 öğe 6 nesne olmalı');
  assert.equal(draw.lastSketch.ok, true);
  assert.equal(draw.lastSketch.failures.length, 0);

  // Tüm Vela çizimleri mum üstü zIndex: 10000 almalı ve ok arrowRight:true taşımalı!
  const allVela = chart.drawings.all();
  assert.equal(allVela.length, 6, '1 öğe = 1 geometri (ayrı text nesnesi açılmaz)');
  assert.ok(allVela.every((d) => d.zIndex === TOP_Z_INDEX), 'tüm çizimler zIndex:10000 olmalı');
  const arrowVela = allVela.find((d) => d.type === 'arrow' && d.style?.lineStyle === 'dashed');
  assert.ok(arrowVela && arrowVela.style.arrowRight === true, 'ok kesinlikle arrowRight:true taşımalı');
  // v7.3.0: etiket çizimin KENDİ native text alanında taşınır (ayrı 'text' nesnesi YOK).
  assert.equal(allVela.filter((d) => d.type === 'text').length, 0, 'ayrı text nesnesi açılmamalı');
  assert.ok(allVela.some((d) => /%25/.test(d.text?.value ?? '')), 'probability: 25 -> %25 etiketi olmalı (%100 değil)');
  assert.ok(!allVela.some((d) => d.text?.value === 'Not'), 'anlamsız "Not" etiketi üretilmemeli');
});

test('P0: aynı kare tuval boş (0 piksel) ise verified:false döner (sahte onay üretilmez)', async () => {
  const bars = makeSeries(100);
  const chart = makeFakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const blankCtx = makeFakeCtx({ blank: true });
  draw._ensureVectorCanvas = () => blankCtx;
  draw._overlayCanvas = { width: 360, height: 420 };

  const pts = [{ id: 'P1', bar: 30, price: bars[30].low }, { id: 'P2', bar: 80, price: bars[80].high }];
  const norm = normalizeSketch([{ kind: 'arrow', from: 'P1', to: 'P2' }], pts, bars);
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  assert.equal(draw.lastSketch.verified, false, 'boş tuvalde verified:false olmalı');
  assert.equal(draw.lastSketch.drawn, 0);
  assert.equal(draw.lastSketch.rendered, 0);
  assert.ok(draw.lastSketch.failures.length >= 1);
});

test('P0: fib aynı zaman damgasında (from.time===to.time) görünür yatay çizgiler üretir', async () => {
  const bars = makeSeries(100);
  const chart = makeFakeChart(bars);
  const draw = new AutoDraw(() => chart);
  const ctx = makeFakeCtx({ blank: false });
  draw._ensureVectorCanvas = () => ctx;
  draw._overlayCanvas = { width: 360, height: 420 };

  const pts = [{ id: 'P1', bar: 50, price: bars[50].low }, { id: 'P2', bar: 50, price: bars[50].high }];
  const norm = normalizeSketch([{ kind: 'fib', from: 'P1', to: 'P2', label: 'Aynı Bar Fib' }], pts, bars);
  await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  assert.equal(draw.lastSketch.verified, true);
  assert.ok(draw.lastSketch.verification.paintedPixels > 0);
});

test('P1: tradePlan düşüş trendinde short, yükselişte long örnek plan döner; <60 mumda noPattern:true döner', () => {
  const downBars = makeSeries(120, { downtrend: true });
  const pDown = A.tradePlan(downBars);
  assert.equal(pDown.ok, true);
  assert.equal(pDown.direction, 'short');
  assert.ok(pDown.target < pDown.entry && pDown.entry < pDown.stop);

  const upBars = makeSeries(120, { downtrend: false });
  const pUp = A.tradePlan(upBars);
  assert.equal(pUp.ok, true);
  assert.equal(pUp.direction, 'long');
  assert.ok(pUp.stop < pUp.entry && pUp.entry < pUp.target);

  const tiny = makeSeries(30);
  const pTiny = A.tradePlan(tiny);
  assert.equal(pTiny.ok, false);
  assert.equal(pTiny.noPattern, true);
});

test('Audit: hafta sonu (Cuma→Pazartesi 72 saat) barSpanMs ve gelecek çapa hesaplarını bozmaz', async () => {
  const wknd = makeSeries(90, { weekendGap: true });
  const span = A.barSpanMs(wknd, 'D');
  assert.equal(span, 86_400_000, '72 saatlik hafta sonu boşluğuna rağmen medyan barSpanMs 1 gün kalmalı');

  const chart = makeFakeChart(wknd);
  const draw = new AutoDraw(() => chart);
  const ctx = makeFakeCtx({ blank: false });
  draw._ensureVectorCanvas = () => ctx;
  draw._overlayCanvas = { width: 360, height: 420 };
  draw.view = () => ({ from: wknd[0].time, to: wknd.at(-1).time + 4 * span });

  const res = draw.run('plan', wknd);
  assert.match(res, /Giriş/);
  const pos = chart.drawings.all().find((d) => d.type === 'position');
  assert.ok(pos, 'position nesnesi çizilmeli');
  assert.ok(pos.anchors[1].time <= wknd.at(-1).time + 5 * span, 'gelecek çapa hafta sonu yüzünden günlerce dışarı taşmamalı');
});

test('B1 & Audit: zoneSet deterministik zoneId üretir; DrawCursor.clear() bekleyen RAF döngüsünü durdurur', () => {
  let t = Date.UTC(2026, 8, 1, 7, 0, 0);
  const bars = Array.from({ length: 160 }, (_, i) => {
    if (i) t += 86_400_000;
    const wave = Math.sin((i / 12) * Math.PI * 2);
    const close = +(112 + wave * 12 + Math.sin(i * 1.3) * 1.2).toFixed(2);
    const open = +(close - 0.5).toFixed(2);
    return { time: t, open, close, high: +(Math.max(open, close) + 2.4).toFixed(2), low: +(Math.min(open, close) - 2.4).toFixed(2), volume: 150_000 };
  });
  const z1 = A.zoneSet(bars).zones;
  const z2 = A.zoneSet(bars).zones;
  assert.deepEqual(z1, z2);
  assert.ok(z1.length > 0 && z1.every((z) => typeof z.zoneId === 'string' && /^D-[DR]-\d+-\d+$/.test(z.zoneId)), JSON.stringify(z1));

  const cur = new DrawCursor(() => null, null);
  const before = cur._epoch;
  cur.clear();
  assert.equal(cur._epoch, before + 1);
  assert.equal(cur._rafId, 0);

  // verifySameFrameObjects boş listede verified:false döner
  const emptyVer = verifySameFrameObjects([], { chart: makeFakeChart() });
  assert.equal(emptyVer.verified, false);
  assert.equal(emptyVer.drawn, 0);
});
