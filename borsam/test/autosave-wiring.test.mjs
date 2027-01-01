// DENETİM 2027-01-01 (A3): autosave'ın uygulamaya BAĞLANTI sözleşmesi.
// Politika katmanı test/autosave.test.mjs'de kilitli; burada main.js'in onu gerçekten
// kullandığı, rozeti beslediği ve kapanışta yazmayı denediği doğrulanır.
// main.js gerçek DOM'da (happy-dom) yüklenir — regex-only testler yerine davranış.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const mainSource = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  .replace(/<script[^>]*><\/script>/g, '');

const define = (key, value) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const window = new Window({ url: 'https://borsam.test/' });
window.document.write(html);
define('window', window);
define('document', window.document);
define('navigator', window.navigator);
define('localStorage', window.localStorage);
define('matchMedia', window.matchMedia.bind(window));
define('getComputedStyle', window.getComputedStyle.bind(window));
define('requestAnimationFrame', (cb) => setTimeout(() => cb(performance.now()), 0));
define('cancelAnimationFrame', (id) => clearTimeout(id));
define('fetch', async () => { throw new Error('autosave-wiring: ağ kapalı'); });
define('Notification', undefined);

await import('../src/main.js');
await new Promise((resolve) => setTimeout(resolve, 80));
const app = globalThis.borsam;

test('A3: grafik araç çubuğunda kayıt durumu rozeti var (renk + metin, aria-live)', () => {
  const badge = document.getElementById('save-state');
  assert.ok(badge, '#save-state öğesi index.html’de yok');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.ok(/saved|pending|failed|idle/.test(badge.dataset.state ?? ''), `bilinmeyen durum: ${badge.dataset.state}`);
});

test('A3: main.js keep() artık bekçiye takılırsa yazımı kirli sayıyor (sessiz kayıp kapalı)', () => {
  assert.match(mainSource, /const keep = \(\) => \{[\s\S]*?else drawingAutosave\.mark\(\);/,
    'keep(), yazılamayan kayıtta autosave.mark() çağırmıyor');
  assert.match(mainSource, /if \(r\.written\) drawingAutosave\.settle\(\{ origin: 'event' \}\)/,
    'başarılı yazım autosave.settle() ile temizlenmiyor');
  assert.ok(!/const keep = \(\) => \{\n  \/\/ Transaction[\s\S]*?if \(loadedScope !== storeKey\(\)\) return;\n  const storageScope/.test(mainSource),
    'eski „sessiz return“ hâli geri geldi');
});

test('A3: autosave başlatılıyor ve yaşam döngüsüne bağlanıyor (kapanış/gizlenme flush’ı)', () => {
  assert.match(mainSource, /drawingAutosave\.start\(\);/);
  assert.match(mainSource, /drawingAutosave\.attachLifecycle\(\{ document, window \}\)/);
});

test('A3: transaction commit yazımı rozeti kirli bırakmıyor; başarısızsa autosave devralıyor', () => {
  assert.match(mainSource, /if \(r1\.ok !== false && r2\.ok !== false && r3\.ok !== false\) drawingAutosave\.settle\(\{ origin: 'transaction' \}\);/);
  assert.match(mainSource, /else drawingAutosave\.mark\(\);\n    \},/);
});

test('A3: flushSave() yazım iddia etmez — engel nedenini bildirir, çökmez', () => {
  assert.equal(typeof app.flushSave, 'function');
  assert.equal(typeof app.saveState, 'function');
  const before = app.saveState();
  assert.equal(typeof before.dirty, 'boolean');
  const r = app.flushSave('test');
  assert.equal(r.written, false, 'grafik hazır değilken „yazıldı“ denmemeli');
  assert.equal(r.skipped, 'chart', 'engel nedeni dönmeli (chart hazır değil)');
  assert.equal(app.saveState().saves, before.saves, 'yazılmayan kayıt sayaç artırmamalı');
});

test('A3: kirli işaretlenen kayıt rozete „kaydediliyor…“ olarak yansıyor', () => {
  const badge = document.getElementById('save-state');
  app.markUnsaved();
  app.flushSave('test2');
  assert.equal(app.saveState().dirty, true, 'yazılamayan kayıt kirli kalmalı (A3 çekirdek kuralı)');
  assert.equal(app.saveState().lastSkip, 'chart');
  assert.equal(badge.dataset.state, 'pending', 'bekleyen yazım rozete yansımadı');
  assert.match(badge.textContent, /kaydediliyor/);
});

test('A3: settle() kirli kaydı temizler ve rozet „kaydedildi“ye döner (commit sonrası)', () => {
  app.markUnsaved();
  assert.equal(app.saveState().dirty, true);
  app.settleSave('test');
  const st = app.saveState();
  assert.equal(st.dirty, false, 'dışarıdan yazıldığını bildiren settle kirliliği temizlemeli');
  assert.equal(st.lastResult.origin, 'test');
  assert.ok(st.lastSavedAt > 0, 'zaman damgası dolu olmalı');
  const badge = document.getElementById('save-state');
  assert.equal(badge.dataset.state, 'saved');
  assert.match(badge.textContent, /kaydedil|kaydetti/, `rozet metni: ${badge.textContent}`);
});
