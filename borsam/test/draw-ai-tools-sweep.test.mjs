// Uygulamanın kendi AI çizim araçlarının (destek, trend, kanal, fibonacci, formasyon,
// yapı, boşluk, order block, likidite, plan) süpürme testi. Gerçekçi sentetik veriyle
// plan üretir; her öğenin türü ve koordinatlarını doğrular.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTool, tools } from '../src/draw.js';

const T0 = 1700000000, DAY = 86400;
// Tekrarlanabilir (tohumlu) rastgele dizi: belirgin impuls dalgaları + boşluklar.
function realisticBars(n = 260) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let c = 100;
  const bars = [];
  for (let i = 0; i < n; i++) {
    const drift = Math.floor(i / 22) % 2 ? 0.9 : -0.8;
    const o = c;
    c = Math.max(5, c + drift + (rnd() - 0.5) * 3);
    const hi = Math.max(o, c) + rnd() * 2.5;
    const lo = Math.min(o, c) - rnd() * 2.5;
    const gap = i % 57 === 0 ? 6 : 0;
    bars.push({ time: T0 + i * DAY, open: o + gap, high: hi + gap, low: lo + gap, close: c + gap, volume: 1000 + rnd() * 900 });
  }
  return bars;
}
// Açık bir boşluk (FVG): 61. mumun düşüğü 59. mumun yükseğinin üzerinde.
function fvgBars() {
  const bars = [];
  let c = 100;
  for (let i = 0; i < 120; i++) {
    let o = c, h, l, cl;
    if (i === 60) { h = c + 9; l = c - 0.2; cl = c + 8.5; }
    else if (i === 61) { o = c + 8.6; h = c + 11; l = c + 8.3; cl = c + 10.8; }
    else { h = Math.max(o, c) + 1; l = Math.min(o, c) - 1; cl = o + Math.sin(i / 5) * 1.5; }
    c = cl;
    bars.push({ time: T0 + i * DAY, open: o, high: h, low: l, close: cl, volume: 1000 });
  }
  return bars;
}

const AI_IDS = ['destek', 'trend', 'kanal', 'fibonacci', 'formasyon', 'yapi', 'bosluk', 'orderblock', 'likidite', 'plan'];
const bars = realisticBars();

test('AI araç kaydı: on araç da kayıtlı ve başlığı var', () => {
  const ids = tools.map((t) => t.id);
  for (const id of AI_IDS) {
    assert.ok(ids.includes(id), `kayıtsız araç: ${id}`);
    assert.ok(tools.find((t) => t.id === id).title, `başlık yok: ${id}`);
  }
});

test('her AI aracı gerçekçi veride hata vermeden plan döndürür', () => {
  for (const id of AI_IDS) {
    const plan = planTool(id, bars, {});
    assert.ok(Array.isArray(plan), `${id} dizi dönmedi`);
  }
});

test('gerçekçi veride plan üreten araçlar: destek, trend, kanal, fibonacci, formasyon, yapı, order block, likidite, plan', () => {
  for (const id of ['destek', 'trend', 'kanal', 'fibonacci', 'formasyon', 'yapi', 'orderblock', 'likidite', 'plan']) {
    assert.ok(planTool(id, bars, {}).length > 0, `${id} boş plan üretti`);
  }
});

test('plan öğeleri sonlu koordinat ve geçerli tür taşır', () => {
  for (const id of AI_IDS) {
    for (const item of planTool(id, bars, {})) {
      assert.equal(typeof item.type, 'string', `${id}: tür eksik`);
      assert.ok(Array.isArray(item.anchors) && item.anchors.length >= 1, `${id}: çapa yok`);
      for (const a of item.anchors) {
        assert.ok(Number.isFinite(a.time) && Number.isFinite(a.price), `${id}: sonsuz çapa ${a.type ?? item.type}`);
      }
    }
  }
});

test('boşluk (FVG): açık bir boşlukta kutu ve FVG öğesi üretir', () => {
  const plan = planTool('bosluk', fvgBars(), {});
  assert.ok(plan.some((p) => p.type === 'fairvaluegap'), 'fairvaluegap yok');
  assert.ok(plan.some((p) => p.type === 'box'), 'box yok');
});

test('boşluk yoksa araç boş plan döndürür (hata yok)', () => {
  const flat = Array.from({ length: 80 }, (_, i) => ({ time: T0 + i * DAY, open: 100, high: 100.5, low: 99.5, close: 100, volume: 1 }));
  assert.deepEqual(planTool('bosluk', flat, {}), []);
});

test('bilinmeyen araç ve boş veri güvenle boş plan verir', () => {
  assert.deepEqual(planTool('yok-boyle-bir-arac', bars, {}), []);
  for (const id of AI_IDS) assert.ok(Array.isArray(planTool(id, [], {})), `${id} boş veride çöktü`);
});
