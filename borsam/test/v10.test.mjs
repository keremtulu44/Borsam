import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { suppressOverlaps, fairValueGaps, orderBlocks, supportResistance } from '../src/analysis.js';
import { declutter2D, fixZoneLabel } from '../src/draw.js';
import {
  BIST30, BIST50, computeScanRow, scanUniverse, scanBreadth,
  filterScanRows, cloudRowsToLocal, loadScanCache, saveScanCache, PRESET_CONFIG,
  isScannerQuery, detectUniverse, shortlistForAi,
} from '../src/scanner.js';

const syms = new Set(JSON.parse(fs.readFileSync(new URL('../src/symbols.json', import.meta.url), 'utf8')).map((x) => x[0]));

const makeBars = (n = 120, base = 100, drift = 0.25) => Array.from({ length: n }, (_, i) => {
  const close = base + i * drift + Math.sin(i / 4) * 3.5;
  return {
    time: 1_700_000_000_000 + i * 86_400_000,
    open: close - 0.8,
    high: close + 2.1,
    low: close - 2.0,
    close,
    volume: 100_000 + (i % 7 === 0 ? 180_000 : 10_000),
  };
});

test('suppressOverlaps eliminates nested FVG/OB zones while keeping opposite directions', () => {
  const input = [
    { up: true, low: 100, high: 120, dist: 5 },  // big FVG
    { up: true, low: 106, high: 112, dist: 6 },  // nested inside big FVG -> DROP
    { up: false, low: 104, high: 114, dist: 7 }, // opposite dir -> KEEP
    { up: true, low: 130, high: 138, dist: 10 }, // separate -> KEEP
  ];
  const out = suppressOverlaps(input, { overlap: 0.45, sameDir: true, keep: 'score' });
  assert.equal(out.length, 3);
  assert.ok(!out.some((z) => z.low === 106 && z.high === 112));
});

test('fairValueGaps, orderBlocks, and supportResistance contain no nested same-direction boxes', () => {
  const bs = makeBars(180, 100, 0.35);
  // Yapay büyük + küçük aynı yönlü FVG oluştur
  bs[160] = { ...bs[160], high: 150, low: 148, close: 149 };
  bs[161] = { ...bs[161], open: 150, high: 170, low: 150, close: 169 };
  bs[162] = { ...bs[162], open: 168, high: 172, low: 164, close: 171 };
  bs[163] = { ...bs[163], open: 166, high: 173, low: 165, close: 170 };
  const fvgs = fairValueGaps(bs, { max: 6 });
  for (let i = 0; i < fvgs.length; i++) {
    for (let j = i + 1; j < fvgs.length; j++) {
      if (fvgs[i].up !== fvgs[j].up) continue;
      const inter = Math.min(fvgs[i].high, fvgs[j].high) - Math.max(fvgs[i].low, fvgs[j].low);
      const minH = Math.min(fvgs[i].high - fvgs[i].low, fvgs[j].high - fvgs[j].low);
      assert.ok(inter <= 0 || inter / minH < 0.45, 'İç içe FVG kaldı!');
    }
  }
  assert.ok(Array.isArray(orderBlocks(bs)));
  assert.ok(Array.isArray(supportResistance(bs)));
});

test('declutter2D leaves distant X labels untouched and separates colliding labels vertically', () => {
  const out = declutter2D([
    { x: 40, y: 100, dir: -1 },
    { x: 240, y: 100, dir: -1 }, // uzak X -> dokunulmamalı!
    { x: 48, y: 102, dir: -1 },  // yakın X & Y -> yukarı itilmeli!
  ], { gapX: 34, gapY: 18, maxShiftY: 54 });
  assert.equal(out[0].y, 100);
  assert.equal(out[1].y, 100);
  assert.ok(out[2].y <= 84);
  assert.equal(out[2].hidden, false);
});

test('fixZoneLabel corrects inverted support/resistance labels relative to price', () => {
  assert.equal(fixZoneLabel('Ana destek', 352, 333.5), 'Ana direnç');
  assert.equal(fixZoneLabel('Güçlü direnç', 300, 333.5), 'Güçlü destek');
  assert.equal(fixZoneLabel('Ana destek', 300, 333.5), 'Ana destek');
});

test('BIST30 and BIST50 universes are valid and exact against symbols.json', () => {
  assert.equal(BIST30.length, 30);
  assert.equal(new Set(BIST30).size, 30);
  assert.equal(BIST50.length, 50);
  assert.equal(new Set(BIST50).size, 50);
  for (const code of BIST50) assert.ok(syms.has(code), `symbols.json içinde yok: ${code}`);
});

test('scanner computes indicators, runs parallel scan with abort, computes breadth and filters', async () => {
  const row = computeScanRow('THYAO', makeBars(120, 200, 0.6));
  assert.equal(row.code, 'THYAO');
  assert.ok(row.rsi14 >= 0 && row.rsi14 <= 100);
  assert.ok(row.skor >= 0 && row.skor <= 100);
  assert.equal(typeof row.emaBull, 'boolean');

  const progress = [];
  const res = await scanUniverse('bist30', {
    force: true,
    concurrency: 4,
    fetchBars: async (id) => makeBars(90, id.includes('THYAO') ? 300 : 100, id.includes('AKBNK') ? -0.8 : 0.4),
    onProgress: (p) => progress.push(p.done),
  });
  assert.equal(res.rows.length, 30);
  assert.equal(progress.at(-1), 30);

  const br = scanBreadth(res.rows);
  assert.equal(br.total, 30);
  assert.equal(br.up + br.down + br.flat, 30);

  const filtered = filterScanRows(res.rows, 'all', { minScore: 60 });
  assert.ok(filtered.every((r) => r.skor >= 60));

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(() => scanUniverse('bist30', { force: true, signal: ac.signal, fetchBars: async () => makeBars(80) }), /durdu/i);
});

test('scanner presets use the same thresholds as the Worker and filter gainers/losers', () => {
  const rows = [
    { code: 'A', gunluk: 1, rsi14: 30, hacimKati: 1.5, skor: 65 },
    { code: 'B', gunluk: 0, rsi14: 31, hacimKati: 1.4, skor: 64 },
    { code: 'C', gunluk: -1, rsi14: 70, hacimKati: 2, skor: 70 },
    { code: 'D', gunluk: null, rsi14: null, hacimKati: null, skor: null },
  ];
  assert.deepEqual(filterScanRows(rows, 'gainers').map((r) => r.code), ['A']);
  assert.deepEqual(filterScanRows(rows, 'losers').map((r) => r.code), ['C']);
  assert.deepEqual(filterScanRows(rows, 'oversold').map((r) => r.code), ['A']);
  assert.deepEqual(filterScanRows(rows, 'overbought').map((r) => r.code), ['C']);
  assert.deepEqual(filterScanRows(rows, 'volume').map((r) => r.code), ['C', 'A']);
  assert.deepEqual(filterScanRows(rows, 'score').map((r) => r.code), ['C', 'A']);
  assert.equal(PRESET_CONFIG.oversoldRsi, 30);
  assert.equal(PRESET_CONFIG.overboughtRsi, 70);
});

test('local and cloud scan caches stay isolated and cloud rows retain radar fields', () => {
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
  try {
    const local = { universe: 'cache-test', source: 'local', at: Date.now(), rows: [{ code: 'LOCAL' }] };
    const cloud = { universe: 'cache-test', source: 'cloud', at: Date.now(), rows: [{ code: 'CLOUD' }] };
    saveScanCache('cache-test', local, 'local');
    saveScanCache('cache-test', cloud, 'cloud');
    assert.equal(loadScanCache('cache-test', undefined, 'local').rows[0].code, 'LOCAL');
    assert.equal(loadScanCache('cache-test', undefined, 'cloud').rows[0].code, 'CLOUD');

    const mapped = cloudRowsToLocal([
      { id: 'BIST:THYAO', price: 123.45, changePct: 1.2, weekPct: 4.5, monthPct: -2,
        rsi: 30, volumeRatio: 1.5, score: 65, squeeze: true, support: 100, resistance: 150 },
      { id: 'BIST:NOT_A_REAL_ASSET', price: 1 },
      null,
    ]);
    assert.equal(mapped.length, 1);
    assert.equal(mapped[0].id, 'BIST:THYAO');
    assert.equal(mapped[0].fiyat, 123.45);
    assert.equal(mapped[0].gunluk, 1.2);
    assert.equal(mapped[0].hafta, 4.5);
    assert.equal(mapped[0].ay, -2);
    assert.equal(mapped[0].rsi14, 30);
    assert.equal(mapped[0].sikisma, true);
    assert.equal(mapped[0].destekUzaklik, 19);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

test('scanner query detection, universe selection, and shortlistForAi work cleanly', () => {
  assert.equal(isScannerQuery('BIST 50 hisselerini tara ve RSI düşük olanları bul'), true);
  assert.equal(isScannerQuery('THYAO grafik analizi'), false);
  assert.equal(detectUniverse('BIST 50 içinde fırsat seç'), 'bist50');
  assert.equal(detectUniverse('BIST 30 en iyi hisseler'), 'bist30');

  const rows = [
    computeScanRow('THYAO', makeBars(100, 300, 0.8)),
    computeScanRow('AKBNK', makeBars(100, 50, -0.4)),
    computeScanRow('GARAN', makeBars(100, 120, 0.2)),
  ];
  const short = shortlistForAi(rows, 'RSI düşük dip yapan hisseleri öner', 2);
  assert.equal(short.length, 2);
  assert.equal(short[0].kod, 'AKBNK');
});

test('v6 HTML contracts expose BIST Radar & AI Picker controls', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['radar-controls', 'btn-scan-run', 'btn-scan-ai', 'scan-breadth', 'radar-presets', 'custom-filter-panel', 'btn-cf-reset']) {
    assert.ok(html.includes(`id="${id}"`), `Eksik id: ${id}`);
  }
});
