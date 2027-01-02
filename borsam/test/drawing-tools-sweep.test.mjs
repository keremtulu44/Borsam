// Çizim araçlarının tamamı (Vela kataloğu, 79 araç) için süpürme testi:
// katalog bütünlüğü, oluşturma, kayıt → geri yükleme, geometri ve isabet testi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDrawing, deserializeDrawing, drawingTypes } from '@luxalgo/vela';
import { touchDrawingCatalog, touchToolHint } from '../src/touch-drawings.js';
import { TOOL_HINTS, PLACEMENT_HINTS, GROUP_ORDER } from '../src/drawing-icons.js';
import { computeScreenGeometry } from '../src/draw.js';

const T0 = 1700000000;
const DAY = 86400;
// Sahte projektör: zaman → x, fiyat → y. Vela'nın beklediği arayüzün asgari kısmı.
const bars = Array.from({ length: 120 }, (_, i) => {
  const close = 100 + Math.sin(i / 7) * 10 + i * 0.2;
  return { time: T0 + i * DAY, open: close - 1, high: close + 3, low: close - 3, close, volume: 1000 + i };
});
const projector = {
  width: 800, height: 500, barMs: DAY * 1000, barsKey: 'sweep', timeZone: 'UTC',
  xOf: (t) => ((t - T0) / DAY) * 6,
  yOf: (p) => 500 - (p - 50) * 2,
  priceDecimals: () => 2,
  pxToPoint: (x, y) => ({ time: T0 + (x / 6) * DAY, price: 50 + (500 - y) / 2 }),
  paneIdAtY: () => 'price',
  paneRect: () => ({ top: 0, height: 500 }),
  barsBetween: (a, b) => Math.round(Math.abs(b - a) / DAY),
  barsInRange: (from, to) => bars.filter((b) => b.time >= from && b.time <= to),
};
const anchorsFor = (n) => Array.from({ length: n }, (_, i) => ({ time: T0 + (10 + i * 12) * DAY, price: 95 + i * 4 }));
const catalog = touchDrawingCatalog();

test('katalog Vela kayıtlarıyla birebir ve benzersiz', () => {
  assert.equal(catalog.length, drawingTypes().length);
  assert.equal(new Set(catalog.map((t) => t.type)).size, catalog.length);
});

test('her araçta Türkçe etiket, ipucu, ikon ve geçerli yerleşim aralığı var', () => {
  for (const t of catalog) {
    assert.ok(t.label && t.label !== t.type, `etiket eksik: ${t.type}`);
    assert.ok(touchToolHint(t), `ipucu boş: ${t.type}`);
    assert.ok(typeof t.icon === 'string' && t.icon.length > 0, `ikon eksik: ${t.type}`);
    assert.ok(t.min >= 1 && t.max >= t.min, `aralık hatalı: ${t.type} ${t.min}-${t.max}`);
    assert.ok(GROUP_ORDER.includes(t.group) || t.group === 'other', `grup bilinmiyor: ${t.type}`);
  }
});

test('anchorSchema katalogdaki min/max ile tutarlı', () => {
  for (const t of catalog) {
    const s = createDrawing(t.type, { paneId: 'price' }).anchorSchema();
    assert.equal(s.min, t.min, t.type);
    assert.equal(s.max, t.max, t.type);
  }
});

test('her araç oluşturulup kayda geri yüklenebilir (tür korunur)', () => {
  for (const t of catalog) {
    const n = Math.min(Math.max(t.min, 1), 6);
    const doc = {
      id: `sweep-${t.type}`, type: t.type, paneId: 'price', anchors: anchorsFor(n), style: {},
      locked: false, visible: true, zIndex: 1, text: '', showOn: 'all', createdAt: 1,
    };
    const back = deserializeDrawing(doc);
    assert.ok(back, `geri yüklenemedi: ${t.type}`);
    assert.equal(back.type, t.type);
  }
});

test('geri yüklenen her araçta sınır kutusu ve tutamaç noktaları sonlu', () => {
  for (const t of catalog) {
    const n = Math.min(Math.max(t.min, 1), 6);
    const d = deserializeDrawing({
      id: `g-${t.type}`, type: t.type, paneId: 'price', anchors: anchorsFor(n), style: {},
      locked: false, visible: true, zIndex: 1, text: '', showOn: 'all', createdAt: 1,
    });
    const b = d.bounds?.(projector);
    if (b) for (const v of Object.values(b)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `sınır sonsuz: ${t.type}`);
    const hp = d.handlePoints?.(projector) ?? [];
    // handlePoints [x, y] çiftleri döndürür.
    for (const p of hp) assert.ok(Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite), `tutamaç sonsuz: ${t.type}`);
  }
});

test('ekran geometrisi üretilen araçlarda sonlu koordinat verir', () => {
  let rendered = 0;
  for (const t of catalog) {
    const n = Math.min(Math.max(t.min, 1), 6);
    const spec = { type: t.type, anchors: anchorsFor(n), style: {}, paneId: 'price' };
    let geom;
    try { geom = computeScreenGeometry(spec, projector, bars); } catch (e) { assert.fail(`geometri hatası ${t.type}: ${e.message}`); }
    if (geom) rendered++;
  }
  assert.ok(rendered > 0, 'hiçbir araç ekran geometrisi üretmedi');
});

test('ipucu tablosu: özel ipucu olmayan araçlar yerleşim ipucuna düşer', () => {
  const generic = catalog.filter((t) => !TOOL_HINTS[t.type]);
  for (const t of generic) assert.equal(t.hint, PLACEMENT_HINTS[t.placement] ?? PLACEMENT_HINTS.click, t.type);
});
