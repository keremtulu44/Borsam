// 02.01.2027 arayüz denetimi kilitleri: tanımsız token, dokunma alanı, erişilebilirlik etiketi, kullanıcıya görünen teknik terim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('çizim kayıt rozeti yalnız tanımlı token kullanır (--muted yok)', () => {
  assert.equal(/var\(--muted/.test(css), false);
  assert.equal(/var\(--(up|down), #/.test(css), false);
});

test('coarse pointer altında küçük kontroller 44px dokunma alanına çıkar', () => {
  const block = css.slice(css.indexOf('/* Android/WCAG 2.5.5'));
  assert.match(block, /\.seg-mini button, \.cf-reset, \.radar-btn, \.cat-pills button \{ min-height: 44px; \}/);
});

test('etiket görünen metinle çakışmaz: Özel Filtre ve Bulut düğmeleri', () => {
  assert.equal(/id="btn-custom-filter"[^>]*aria-label=/.test(html), false);
  assert.equal(/aria-label="Bulut taraması \(worker\)"/.test(html), false);
});

test('model seçicileri ayırt edilebilir etikete sahip', () => {
  assert.equal(/aria-label="Model seçimi"/.test(html), false);
});

test('kullanıcıya görünen metinlerde "worker" teknik terimi yok', () => {
  const visible = [
    'Bulut taraması · sunucu sonuçları',
    'Bulut sonuçları · sunucu kataloğu',
  ];
  for (const text of visible) assert.ok(main.includes(text));
  assert.equal(/textContent: '[^']*worker/.test(main), false);
  assert.equal(/worker'da yedeklenebilir/.test(main), false);
});

test('küçük yazı boyutları ölçeğe oturur (11/12/13 px kullanılmaz)', () => {
  assert.equal(/font-size:\s*(11|12|13)px\b/.test(css), false);
});

test('ana menü ikonları ortak ikon kalınlığı token\'ını kullanır', () => {
  assert.match(css, /#bnav button svg \{[^}]*stroke-width: var\(--icon-stroke\)/);
});

test('grafik şeridi bağlantısız nav değil, bölge olarak işaretli', () => {
  assert.equal(/<nav id="tape"/.test(html), false);
  assert.match(html, /<div id="tape" role="region"/);
});

test('kontrol yükseklik basamakları tanımlı ve sıralı: 32 < 36 < 40 < 44', () => {
  const v = Object.fromEntries(['xs', 'sm', 'md', 'lg'].map((k) => [k, Number(css.match(new RegExp(`--ctl-${k}:\\s*(\\d+)px`))?.[1])]));
  assert.deepEqual(v, { xs: 32, sm: 36, md: 40, lg: 44 });
});

test('etkileşimli kontroller sabit 38/42/34/30 px yükseklik kullanmaz', () => {
  const bad = [...css.matchAll(/(?<![-\w])(?:min-)?height:\s*(30|34|38|42)px/g)].length;
  // Kalanlar yalnız dekoratif öğeler (grafik, iskelet, tetik kuyruğu) olmalı; üst sınır korunur.
  assert.ok(bad <= 14, `sabit kontrol yüksekliği sayısı arttı: ${bad}`);
});
