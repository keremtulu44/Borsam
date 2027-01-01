// Kullanıcı raporundaki "Ayarlar ve çoğu buton çalışmıyor" akışının DOM düzeyinde
// kalıcı regresyonu. Bu testler yalnızca handler'ın varlığını değil, gerçek
// .click() sonrası görünen panel/görünüm/state değişimini kontrol eder.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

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
define('fetch', async () => { throw new Error('button-interactions: ağ kapalı'); });
define('Notification', undefined);

const rejections = [];
process.on('unhandledRejection', (error) => rejections.push(error));
const sleep = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const $ = (id) => document.getElementById(id);
const sheetButton = (text) => [...document.querySelectorAll('#sheet-body button')]
  .find((button) => button.textContent.trim().includes(text));

before(async () => {
  await import('../src/main.js');
  await sleep(80);
});

test('Ayarlar her iki butondan gerçek tıklamayla açılıp kapanıyor', () => {
  for (const id of ['btn-hub-settings', 'btn-settings']) {
    $(id).click();
    assert.equal($('sheet').open, true, `${id} Ayarlar penceresini açmadı`);
    assert.equal($('sheet-title').textContent, 'Ayarlar');
    $('btn-sheet-close').click();
    assert.equal($('sheet').open, false, `${id} sonrası pencere kapanmadı`);
  }
});

test('tema, alt sekmeler ve ana sayfa arama butonları görünümü değiştiriyor', () => {
  const beforeTheme = document.documentElement.dataset.theme;
  $('btn-theme').click();
  assert.notEqual(document.documentElement.dataset.theme, beforeTheme, 'tema tıklaması rengi değiştirmedi');

  for (const view of ['ai', 'markets', 'home']) {
    document.querySelector(`#bnav [data-nav="${view}"]`).click();
    assert.equal(document.body.dataset.view, view, `${view} sekmesi açılmadı`);
  }
  $('home-search-btn').click();
  assert.equal(document.body.dataset.view, 'markets', 'ana sayfa araması Piyasalar’a gitmedi');
  document.querySelector('#bnav [data-nav="home"]').click();
  $('home-see-all').click();
  assert.equal(document.body.dataset.view, 'markets', 'Tümü butonu Piyasalar’a gitmedi');
  document.querySelector('#bnav [data-nav="home"]').click();
});

test('Ayarlar içindeki dinamik tema, API, derinlik ve izin butonları state’i güncelliyor', () => {
  $('btn-hub-settings').click();
  sheetButton('Salt Okunur').click();
  assert.equal(globalThis.borsam.settings.mcp.permission, 'readonly');
  sheetButton('/v1/ask (yedek)').click();
  assert.equal(globalThis.borsam.settings.apiMode, 'ask');
  sheetButton('Dengeli').click();
  assert.equal(globalThis.borsam.settings.depth, 'balanced');
  sheetButton('Açık').click();
  assert.equal(globalThis.borsam.settings.theme, 'light');
  assert.equal(document.documentElement.dataset.theme, 'light');
  assert.equal(JSON.parse(localStorage.getItem('borsam.settings')).apiMode, 'ask');
  $('btn-sheet-close').click();
});

test('alarm koşul, kurma ve silme butonları kalıcı alarmı gerçekten değiştiriyor', async () => {
  localStorage.removeItem('borsam.alerts');
  $('btn-hub-alarm').click();
  assert.equal($('sheet-title').textContent, 'Fiyat Alarmları');
  sheetButton('Altına inince').click();
  const price = document.querySelector('#sheet-body input[type="number"]');
  assert.ok(price, 'alarm seviyesi girişi yok');
  price.value = '999999';
  sheetButton('Alarmı kur').click();
  await sleep();
  let alerts = JSON.parse(localStorage.getItem('borsam.alerts') || '[]');
  assert.equal(alerts.length, 1, 'alarm kaydedilmedi');
  assert.equal(alerts[0].condition, 'below', 'seçilen koşul kaydedilmedi');
  sheetButton('Sil').click();
  await sleep();
  alerts = JSON.parse(localStorage.getItem('borsam.alerts') || '[]');
  assert.equal(alerts.length, 0, 'alarm silinmedi');
  $('btn-sheet-close').click();
});

test('etkileşim testleri sırasında yakalanmamış promise reddi oluşmuyor', async () => {
  await sleep(100);
  assert.deepEqual(rejections.map((error) => String(error?.message || error)), []);
});
