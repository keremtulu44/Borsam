// ui-helpers (v7.5.2 main.js bölme 1. dilim): saf biçimlendirme/depolama yardımcıları.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { $, el, load, save, sleep, num, pct, spanPrice, TF, TAPE, TAPE_SHORT, shortCode, ICONS } from '../src/ui-helpers.js';

test('ui-helpers: sayı ve yüzde biçimlendirme (tr-TR)', () => {
  assert.equal(num(1234.5), '1.234,50');
  assert.equal(num(0), '0,00');
  assert.equal(pct(1.5), '+%1,50');
  assert.equal(pct(-2.25), '−%2,25');
  assert.equal(pct(0.001), '%0,00');
});

test('ui-helpers: spanPrice ve shortCode', () => {
  assert.equal(spanPrice(10, 10, null), '10,00');
  assert.equal(spanPrice(10, 12, null), '10,00 – 12,00');
  assert.equal(shortCode({ code: 'GRAMALTIN' }), 'GRAM ALTIN');
  assert.equal(shortCode({ code: 'THYAO' }), 'THYAO');
  assert.equal(shortCode(null), '');
});

test('ui-helpers: etiketler, şerit ve ikonlar', () => {
  assert.equal(TF.D, 'Günlük');
  assert.equal(TF['15'], '15 dk');
  assert.ok(TAPE.includes('BIST:XU100'));
  assert.equal(TAPE_SHORT.XU100, 'BIST 100');
  assert.ok(ICONS.star && ICONS.bell && ICONS.check);
});

test('ui-helpers: depolama Node ortamında güvenli varsayılan döner; DOM yardımcıları tanımlı', () => {
  // Node'da localStorage/document yok: load varsayılanı, save sessizce geçer.
  assert.equal(load('yok-boyle-bir-anahtar', 42), 42);
  assert.doesNotThrow(() => save('x', { a: 1 }));
  assert.equal(typeof $, 'function');
  assert.equal(typeof el, 'function');
  assert.equal(typeof sleep, 'function');
});
