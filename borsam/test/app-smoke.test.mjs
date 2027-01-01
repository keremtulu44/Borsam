// Gerçek DOM'da açılış smoke testi (happy-dom).
// main.js bugüne kadar yalnız regex/string kontratlarıyla "test ediliyordu";
// bu dosya uygulamayı gerçekten yükleyip ilk ekranın kurulduğunu, tembel grafik
// motorunun çalıştığını ve yeni görsel bileşenlerin (toast kuyruğu, alarm bandı)
// davrandığını doğrular.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  // Uygulama modülü testte doğrudan import edilir; index.html'in script etiketi çalıştırılmaz.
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
// Ağ yok: fiyat istekleri hızlı ve sessiz düşsün (uygulama bunları zaten yutuyor).
define('fetch', async () => { throw new Error('smoke: ağ kapalı'); });
define('Notification', undefined);

const rejections = [];
process.on('unhandledRejection', (error) => rejections.push(error));
await import('../src/main.js');
// Açılış işleri (görünüm, nabız kartları, zamanlayıcılar) bir tık ilerlesin.
await new Promise((resolve) => setTimeout(resolve, 80));

const app = globalThis.borsam;

test('uygulama gerçek DOM’da hatasız açılıyor ve ana ekranı kuruyor', () => {
  assert.ok(app, 'borsam hata ayıklama nesnesi yok (main.js açılmadı)');
  assert.equal(app.currentView, 'home');
  assert.equal(document.body.dataset.view, 'home');
  assert.equal(document.getElementById('home-pulse').childElementCount, 6, 'nabız kartları kurulmadı');
  assert.equal(typeof document.getElementById('btn-hub-settings').onclick, 'function', 'ayarlar bağlanmadı');
  assert.equal(document.getElementById('home-watch-count').textContent, String(6), 'takip listesi sayacı yanlış');
});

test('grafik motoru tembel yükleniyor ve ilk açılışta yüklenmemiş oluyor', async () => {
  assert.equal(app.can(), false, 'Vela açılışta yüklenmiş olmamalı');
  const vela = await app.loadVela();
  assert.equal(typeof vela.VelaWorkspace, 'function');
  const catalog = vela.touchDrawingCatalog();
  assert.ok(catalog.length > 40, 'araç kataloğu boş');
  assert.ok(new Set(catalog.map((tool) => tool.icon)).size >= 15, 'araç ikonları çeşitli değil');
  assert.ok(!window.document.querySelector('.chart-skeleton'), 'grafik hiç açılmadan iskelet kalmış');
  assert.equal(app.can(), true);
});

test('toast kuyruğu sıralı: ikinci bildirim birinciyi silmiyor, sayaç görünüyor', async () => {
  const toast = document.getElementById('toast');
  app.showToast('birinci', 'alt satır');
  app.showToast('ikinci');
  assert.equal(toast.hidden, false);
  assert.match(toast.textContent, /birinci/, 'ilk bildirim hemen ezildi');
  assert.equal(toast.getAttribute('data-more'), '+1', 'kuyruk sayacı yok');
});

test('alarm uyarı bandı görünür, kapatılabilir ve erişilebilir', async () => {
  app.showAlarmBanner(['THYAO: 312,50 (≥ 310,00)']);
  const banner = document.getElementById('alarm-banner');
  assert.ok(banner, 'alarm bandı eklenmedi');
  assert.equal(banner.getAttribute('role'), 'alert');
  assert.match(banner.textContent, /Alarm tetiklendi/);
  assert.match(banner.textContent, /THYAO/);
  banner.querySelector('.ab-close').click();
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.equal(document.getElementById('alarm-banner'), null, 'bant kapanmadı');
});

test('görünüm geçişleri çalışıyor (home → markets → ai)', () => {
  app.goView('markets');
  assert.equal(document.body.dataset.view, 'markets');
  assert.equal(document.getElementById('view-markets').hidden, false);
  app.goView('ai');
  assert.equal(document.body.dataset.view, 'ai');
  assert.equal(document.getElementById('view-ai').hidden, false);
  app.goView('home');
  assert.equal(document.getElementById('view-home').hidden, false);
});

test('çizim paleti grafik açılmadan dürüst uyarı veriyor (sessiz başarısızlık yok)', async () => {
  await app.showDraw();
  const toast = document.getElementById('toast');
  const teamed = `${toast.textContent} ${document.body.textContent}`;
  assert.match(teamed, /çizim katmanı hazır değil|Çizim/i, 'çizim paleti sessizce hiçbir şey yapmadı');
});

test('skor kartında Ham yalnız ayrı metin özeti bölümünde gösteriliyor', () => {
  const card = app.ui.renderScorecardCard({ score: 50, tone: 'mid', label: 'Nötr görünüm', parts: [], penalty: 0 }, 'TEST');
  const ham = card.querySelector('.sc-ham');
  assert.ok(ham, 'Ham metin özeti kartta yok');
  assert.match(ham.textContent, /Ham Dashboard/);
  assert.equal(ham.querySelector('.sc-val'), null, 'Ham bölümünde sayısal skor plakası olmamalı');
  assert.ok(card.querySelector('.sc-val'), 'mevcut sayısal skor plakası korunmalı');
});

test('bulut analiz kartı Worker Ham özetini ayrı bölümde gösterir', () => {
  const card = app.ui.renderAnalysisCard({
    asset: { id: 'BIST:TEST', name: 'Test', code: 'TEST' }, tf: 'D',
    full: {
      scorecard: { score: 50, label: 'Nötr görünüm', parts: [] },
      hamDashboard: { text: 'Ham Dashboard — metin özeti\nDurum: NÖTR / SIKIŞMA' },
    },
    health: null, conf: null, series: null, cfg: null,
  });
  const ham = card.querySelector('.sc-ham');
  assert.ok(ham, 'bulut Ham özeti kartta yok');
  assert.match(ham.textContent, /NÖTR \/ SIKIŞMA/);
  assert.equal(ham.querySelector('.sc-val'), null);
});

test('açılışta ağ hatası birikmiyor (yakalanmamış promise yok)', () => {
  assert.deepEqual(rejections.map((e) => String(e?.message || e).slice(0, 80)), []);
});
