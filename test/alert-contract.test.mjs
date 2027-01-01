// 2027-01-01 denetimi (W8): alarm değerlendirme kuralları tek kaynakta.
// Uygulama alarmları localStorage'da tutar; Worker Durable Object BULUTA yedeklenmiş
// alarmları telefon kapalıyken tarar. Kural iki tarafta ayrı yazıldığında sürüklenme
// kaçınılmaz: eski Worker heuristiği `above` olmayan koşulu `below` sayıyordu — yedeğe
// karışan/bozulan bir kayıt kullanıcının alarmını TERS yönden tetikleyip yedekten
// kalıcı olarak SİLEBİLİYORDU. Artık iki katman aynı modülü import ediyor
// (borsam/src/alerts.js + src/relay-do.js); parite testi: borsam/test/alert-parity.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_PROTOCOL_VERSION, ALERT_CONDITIONS, isValidAlertCondition,
  alarmEvent, alertText, checkAlerts, isTriggered, makeAlert, normalizeAlert,
} from '../shared/alert-contract.js';

const NOW = Date.parse('2027-01-01T10:00:00Z');
const mk = (over = {}) => makeAlert({ assetId: 'BIST:THYAO', condition: 'above', price: 250, now: NOW, id: 'a1', ...over });

test('alarm zarı sürümlenir ve koşullar beyaz listedir', () => {
  assert.equal(ALERT_PROTOCOL_VERSION, '2027-01-01.a1');
  assert.deepEqual(ALERT_CONDITIONS, ['above', 'below']);
  assert.ok(isValidAlertCondition('above') && isValidAlertCondition('below'));
  assert.ok(!isValidAlertCondition('crosses_above'), 'tanınmayan koşul kabul edilmez');
  assert.ok(!isValidAlertCondition(undefined), 'koşulsuz kayıt "varsayılan yön" almaz');
  assert.ok(!isValidAlertCondition('ABOVE'), 'büyük/küçük harf duyarlı — normalize de reddeder');
});

test('makeAlert bozuk girdiyi üretmez (null), geçerli girdiyi sabit kuralla üretir', () => {
  assert.deepEqual(mk(), { id: 'a1', assetId: 'BIST:THYAO', condition: 'above', price: 250, createdAt: NOW });
  assert.equal(makeAlert({ assetId: 'BIST:THYAO', condition: 'crosses_above', price: 250, now: NOW }), null);
  assert.equal(makeAlert({ assetId: '  ', condition: 'above', price: 250, now: NOW }), null);
  assert.equal(makeAlert({ assetId: 'BIST:THYAO', condition: 'above', price: 0, now: NOW }), null);
  assert.equal(makeAlert({ assetId: 'BIST:THYAO', condition: 'above', price: 'x', now: NOW }), null);
  assert.equal(makeAlert({ assetId: 'BIST:THYAO', price: 250, now: NOW }), null, 'koşulsuz varsayım yok');
  // id üretilirken random enjekte edilebilir (deterministik test + çakışmasızlık)
  const auto = makeAlert({ assetId: 'BIST:THYAO', condition: 'above', price: 250, now: NOW, random: () => 0 });
  assert.match(auto.id, /^al_/);
  assert.notEqual(auto.id, makeAlert({ assetId: 'BIST:THYAO', condition: 'above', price: 250, now: NOW + 1, random: () => 0 }).id);
});

test('W8: tanınamayan koşul ASLA tetiklemez ve kayıt silinmez', () => {
  const bad = { id: 'a1', assetId: 'BIST:THYAO', condition: 'crosses_above', price: 250 };
  assert.equal(isTriggered(bad, 10), false, 'eski heuristik: 10 < 250 → "below" sayıp tetiklerdi');
  assert.equal(isTriggered(bad, 999), false);
  assert.equal(isTriggered({ id: 'a2', assetId: 'BIST:THYAO', price: 250 }, 999), false, 'koşulsuz kayıt da tetiklemez');

  const r = checkAlerts([bad], { 'BIST:THYAO': 999 });
  assert.deepEqual(r.fired, [], 'bozuk koşul fire etmez');
  assert.equal(r.remaining.length, 1, 'bozuk koşul silinmez (kullanıcı verisi korunur)');
  assert.equal(r.invalid.length, 1, 'bozuk koşul raporlanır');
  assert.equal(r.remaining[0].id, 'a1');
});

test('normalizeAlert: yedekten/depodan gelen kaydı süzer, düzeltilemeyeni atar', () => {
  assert.deepEqual(normalizeAlert(mk(), { now: NOW }), mk());
  assert.equal(normalizeAlert(mk({ condition: 'ABOVE' }), { now: NOW }), null);
  assert.equal(normalizeAlert(mk({ condition: undefined }), { now: NOW }), null);
  assert.equal(normalizeAlert(mk({ price: -5 }), { now: NOW }), null);
  assert.equal(normalizeAlert(mk({ assetId: '' }), { now: NOW }), null);
  assert.equal(normalizeAlert(null, { now: NOW }), null);
  assert.equal(normalizeAlert('nope', { now: NOW }), null);
  assert.equal(normalizeAlert(mk(), { now: NOW, isAssetValid: () => false }), null, 'katalogda yoksa reddedilir');
  // id/createdAt korunur (bulut yedeği ile uygulama kaydı aynı kimliği taşır)
  const kept = normalizeAlert({ id: 'old1', createdAt: 123, assetId: 'BIST:ASELS', condition: 'below', price: 5 }, { now: NOW });
  assert.deepEqual({ id: kept.id, createdAt: kept.createdAt, condition: kept.condition }, { id: 'old1', createdAt: 123, condition: 'below' });
});

test('yönlü tetikleme: above ≥, below ≤, eşitlik tetikler', () => {
  const up = mk({ condition: 'above', price: 250 });
  const down = mk({ id: 'a2', condition: 'below', price: 250 });
  assert.equal(isTriggered(up, 250), true);
  assert.equal(isTriggered(up, 249.9), false);
  assert.equal(isTriggered(down, 250), true);
  assert.equal(isTriggered(down, 250.1), false);
  assert.equal(isTriggered(up, 0), false, 'sıfır/eksik fiyat anlamsızdır');
  assert.equal(isTriggered(up, null), false);
});

test('checkAlerts: varlık eşleşmesi, tek tetiklenme, toptan durum', () => {
  const a = mk({ id: 'a1', assetId: 'BIST:THYAO', condition: 'above', price: 250 });
  const b = mk({ id: 'b2', assetId: 'BIST:GARAN', condition: 'below', price: 200 });
  const c = mk({ id: 'c3', assetId: 'BINANCE:BTCUSDT', condition: 'above', price: 100_000 });
  const r = checkAlerts([a, b, c], { 'BIST:THYAO': 260, 'BIST:GARAN': 205 });
  assert.deepEqual(r.fired.map((f) => f.id), ['a1'], 'yalnız eşleşen varlık + yön tetikler');
  assert.equal(r.fired[0].seenPrice, 260);
  assert.deepEqual(r.remaining.map((x) => x.id), ['b2', 'c3'], 'fiyatı olmayan varlık tetiklemez, bekler');
  assert.deepEqual(r.invalid, []);

  const all = checkAlerts([a], { 'BIST:THYAO': 300 });
  assert.equal(all.fired.length, 1);
  assert.deepEqual(all.remaining, [], 'tetiklenen kural düşer (alarm tek seferlik)');
  assert.deepEqual(checkAlerts(null, {}), { fired: [], remaining: [], invalid: [] });
});

test('alarm olayı + kullanıcı metni tek kaynaklı', () => {
  const fired = { ...mk(), seenPrice: 260 };
  const ev = alarmEvent(fired, 260, NOW);
  assert.deepEqual(ev, {
    id: 'a1', assetId: 'BIST:THYAO', condition: 'above', price: 250, seenPrice: 260, at: NOW,
  });
  assert.equal(alarmEvent(fired, 260, NOW).id, 'a1', 'olay id = kural id (dedup anahtarı)');
  assert.match(alertText(fired, (id) => 'Türk Hava Yolları'), /Türk Hava Yolları/);
  assert.match(alertText(fired), /≥ 250/);
  assert.match(alertText({ ...mk({ condition: 'below' }), seenPrice: 4 }), /≤/);
});
