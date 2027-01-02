// Kullanıcıya gösterilen hata metinleri: teknik ayrıntı sızmaz, bir sonraki adım söylenir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { humanizeError } from '../src/user-errors.js';

test('bilinen kodlar Türkçe ve eyleme yönelik mesaja çevrilir', () => {
  assert.equal(humanizeError({ code: 'budget_exceeded' }), 'Çok sık istek gönderildi. Birkaç saniye sonra tekrar deneyin.');
  assert.equal(humanizeError({ code: 'aborted', message: 'x' }), 'İşlem iptal edildi.');
});

test('ağ ve sunucu hataları kullanıcı diliyle anlatılır', () => {
  assert.match(humanizeError(new TypeError('Failed to fetch')), /Bağlantı kurulamadı/);
  assert.match(humanizeError(new Error('HTTP 503 Service Unavailable')), /Sunucuda geçici/);
  assert.match(humanizeError(new Error('HTTP 401')), /Yetki reddedildi/);
});

test('teknik metin (kod adı, API, JSON) kullanıcıya sızmaz', () => {
  const fallback = 'İşlem tamamlanamadı. Tekrar deneyin.';
  assert.equal(humanizeError(new Error('tool_call_failed: {"x":1}')), fallback);
  assert.equal(humanizeError(new Error('Vela drawing update API’sı gerekli')), fallback);
  assert.equal(humanizeError(new Error('x'.repeat(300))), fallback);
});

test('kısa ve insana dönük mesajlar olduğu gibi korunur', () => {
  assert.equal(humanizeError(new Error('Bu varlık için alarm yok.')), 'Bu varlık için alarm yok.');
  assert.equal(humanizeError(null), 'İşlem tamamlanamadı. Tekrar deneyin.');
});
