import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { drawingTypes } from '@luxalgo/vela';
import { touchDrawingCatalog } from '../src/touch-drawings.js';
import { loadScanCache, saveScanCache } from '../src/scanner.js';

test('manuel çizim paleti Vela kayıtlarındaki bütün araçları eksiksiz ve tekrar etmeden listeler', () => {
  const nativeTypes = drawingTypes().map((item) => String(item.type));
  const catalog = touchDrawingCatalog();
  assert.equal(catalog.length, nativeTypes.length);
  assert.deepEqual(new Set(catalog.map((item) => item.type)), new Set(nativeTypes));
  assert.equal(new Set(catalog.map((item) => item.type)).size, catalog.length);
  for (const tool of catalog) {
    assert.ok(tool.label, `${tool.type} için etiket yok`);
    assert.ok(['click', 'drag', 'freehand'].includes(tool.placement), `${tool.type} için yerleşim modu geçersiz`);
    assert.ok(Number.isFinite(tool.min) && tool.min >= 1, `${tool.type} için minimum anchor geçersiz`);
    assert.ok(Number.isFinite(tool.max) && tool.max >= tool.min, `${tool.type} için maksimum anchor geçersiz`);
    // Palet görsel: her araç kendi (veya grubunun) ikon path'ini taşır.
    assert.ok(typeof tool.icon === 'string' && /^M/.test(tool.icon), `${tool.type} için ikon yolu yok`);
  }
  // Aynı gruptaki araçlar bile farklı simge alabilmeli: en az 15 farklı ikon beklenir.
  assert.ok(new Set(catalog.map((t) => t.icon)).size >= 15, 'araç ikonları yeterince çeşitli değil');
});

test('taze tarama önbelleği kullanılır; eski önbellek kullanılmaz ve yeniden tarama tetiklenir', () => {
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
  try {
    const fresh = { universe: 'ux-fresh', source: 'local', at: Date.now(), rows: [{ code: 'TEST' }] };
    saveScanCache('ux-fresh', fresh, 'local');
    assert.equal(loadScanCache('ux-fresh', 60_000, 'local'), fresh);

    const stale = { universe: 'ux-stale', source: 'local', at: Date.now() - 60_000, rows: [{ code: 'OLD' }] };
    saveScanCache('ux-stale', stale, 'local');
    assert.equal(loadScanCache('ux-stale', 1_000, 'local'), null);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

test('açık tema ikincil metin ve ton rozetleri WCAG AA kontrastını korur', () => {
  const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const block = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\}/)?.[1];
  assert.ok(block, 'açık tema değişkenleri bulunamadı');
  const value = (name) => block.match(new RegExp(`--${name}:\\s*([^;]+)`))?.[1].trim();
  const color = (raw) => {
    assert.ok(raw, 'renk değeri eksik');
    if (raw[0] === '#') {
      const h = raw.slice(1);
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
    }
    const parts = raw.match(/rgba?\(([^)]+)\)/)?.[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    assert.ok(parts?.length >= 3, `desteklenmeyen renk: ${raw}`);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const blend = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1,
  });
  const luminance = (c) => {
    const channel = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
  };
  const contrast = (a, b) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };
  for (const background of ['bg', 'surface', 'surface-2', 'surface-3']) {
    const ratio = contrast(color(value('mute')), color(value(background)));
    assert.ok(ratio >= 4.5, `--mute/${background} kontrastı ${ratio.toFixed(2)} < 4.5`);
  }
  for (const tone of ['up', 'down']) {
    for (const background of ['bg', 'surface', 'surface-2']) {
      const bg = blend(color(value(`${tone}-soft`)), color(value(background)));
      const ratio = contrast(color(value(tone)), bg);
      assert.ok(ratio >= 4.5, `--${tone} rozeti/${background} kontrastı ${ratio.toFixed(2)} < 4.5`);
    }
  }
});
