// DENETİM 2027-01-01 (W8): alarm paritesi — uygulama (borsam/src/alerts.js) ve Worker
// (src/relay-do.js → sweepAlarms) AYNI shared/alert-contract.js import ederler.
// Burada parite iki yolla kilitlenir:
//  1) Uygulama modülünün dışa aktarımları shared modülün fonksiyonlarıyla birebir aynı olmalı.
//  2) relay-do.js kaynağı kendi heuristiğini tekrar içermemeli (grep kilidi).
// Böylece ileride biri "hızlı düzeltme" ile kuralı yerelle yazarsa test kırılır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as shared from '../../shared/alert-contract.js';
import * as alerts from '../src/alerts.js';

test('uygulama alarm API’si shared sözleşmeye delege eder (aynı fonksiyon referansları)', () => {
  assert.equal(alerts.checkAlerts, shared.checkAlerts);
  assert.equal(alerts.isTriggered, shared.isTriggered);
  assert.equal(alerts.ALERT_PROTOCOL_VERSION, shared.ALERT_PROTOCOL_VERSION);
  assert.deepEqual(alerts.ALERT_CONDITIONS, shared.ALERT_CONDITIONS);
  assert.equal(alerts.isValidAlertCondition('above'), true);
  assert.equal(alerts.isValidAlertCondition('between'), false);
});

test('uygulama üzerinden kurulan alarm, bulut taramasında aynı sonucu verir', () => {
  const now = Date.parse('2027-01-01T10:00:00Z');
  const up = alerts.makeAlert({ assetId: 'BIST:THYAO', condition: 'above', price: 250, now, id: 'p1' });
  const down = alerts.makeAlert({ assetId: 'BIST:THYAO', condition: 'below', price: 250, now, id: 'p2' });
  assert.ok(up && down);

  // Uygulamanın gördüğü fiyatla bulutun gördüğü fiyat aynı → aynı karar.
  for (const price of [249.9, 250, 250.1]) {
    const app = alerts.checkAlerts([up, down], { 'BIST:THYAO': price });
    const cloud = shared.checkAlerts([up, down], { 'BIST:THYAO': price });
    assert.deepEqual(app, cloud, `${price} için kararlar ayrıştı`);
  }

  // Uygulamanın kurmadığı bir koşul bulutta ters yöne yorumlanamaz.
  const stray = { id: 'p3', assetId: 'BIST:THYAO', condition: 'crosses', price: 250 };
  assert.equal(alerts.isTriggered(stray, 1), false);
  const cloudRun = shared.checkAlerts([stray], { 'BIST:THYAO': 1 });
  assert.deepEqual(cloudRun.fired, []);
  assert.equal(cloudRun.invalid.length, 1);
  assert.equal(cloudRun.remaining.length, 1, 'bozuk kayıt yedekten silinmez');
});

test('W8 kilidi: relay-do.js kendi alarm heuristiğini taşımıyor', () => {
  const relay = readFileSync(new URL('../../src/relay-do.js', import.meta.url), 'utf8');
  assert.match(relay, /from '\.\.\/shared\/alert-contract\.js'/);
  assert.ok(!/condition === 'above' \? seen >= a\.price : seen <= a\.price/.test(relay),
    'eski heuristik geri geldi: yukarı olmayan her koşul aşağı sayılıyor');
  assert.ok(!/Object\.entries\(a\.condition/.test(relay));
  // Kota: tarama en fazla 4 eşzamanlı alt-istekle çalışır (bulut kotası disiplini).
  assert.match(relay, /Math\.min\(4, ids\.length\)/);
  // Bozuk kayıtlar sessizce yutulmuyor: tarama sayacı dönüşte taşınır.
  assert.match(relay, /invalid: invalid\.length/);
});
