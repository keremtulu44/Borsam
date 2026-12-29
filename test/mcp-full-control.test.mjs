// v7.9 "Tam Kontrol" onay politikası: ajan hisse/zaman dilimi/görünüm değiştirirken
// onay kartı bekletilmez; Tam Kontrol profilinde mutasyonlar da doğrudan uygulanır.
// Bu dosya politikanın sessizce geri dönmemesini sağlar.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPROVAL_BYPASS_PROFILE, classifyOperation, requiresApproval,
} from '../shared/approval-contract.js';

test('gezinme komutları (open_asset / set_viewport) mutasyon sayılmaz', () => {
  for (const [method, params] of [
    ['open_asset', { symbol: 'BIST:THYAO', timeframe: '15' }],
    ['set_viewport', { lastN: 60 }],
  ]) {
    const info = classifyOperation({ method, params });
    assert.equal(info.mutating, false, `${method} mutasyon sayılmamalı`);
    assert.equal(info.kind, 'navigation', `${method} gezinme olarak sınıflanmalı`);
  }
});

test('çizim/silme/replay gerçek mutasyon olarak kalır', () => {
  for (const method of ['draw_layer', 'draw_custom_sketch', 'delete_drawings', 'clear_drawings', 'undo_drawing']) {
    assert.equal(classifyOperation({ method, params: {} }).mutating, true, method);
  }
  assert.equal(classifyOperation({ method: 'manage_replay', params: { action: 'start' } }).mutating, true);
  assert.equal(classifyOperation({ method: 'manage_replay', params: { action: 'state' } }).mutating, false);
});

test('onay politikası: full onay istemez, chart_alert mutasyonda ister', () => {
  assert.equal(APPROVAL_BYPASS_PROFILE, 'full');
  const draw = { method: 'draw_layer', params: { layer: 'orderblock' } };
  const nav = { method: 'open_asset', params: { symbol: 'BIST:GARAN', timeframe: '60' } };
  assert.equal(requiresApproval({ permission: 'full', ...draw }), false, 'Tam Kontrol onay istememeli');
  assert.equal(requiresApproval({ permission: 'chart_alert', ...draw }), true, 'Grafik & Alarm profili onay istemeli');
  assert.equal(requiresApproval({ permission: 'chart_alert', ...nav }), false, 'hisse/TF geçişi onay istememeli');
  assert.equal(requiresApproval({ permission: 'readonly', ...nav }), false, 'gezinme hiçbir profilde onay kartı açmaz');
  assert.equal(requiresApproval({ permission: 'full', method: 'future_method', params: {} }), false);
});

test('uygulama içi asistan eylemleri: symbol/timeframe/viewport gezinme', () => {
  for (const type of ['symbol', 'asset', 'timeframe', 'viewport']) {
    const info = classifyOperation({ type });
    assert.equal(info.mutating, false, `${type} gezinme olmalı`);
    assert.equal(info.kind, 'navigation');
  }
  for (const type of ['draw', 'erase', 'delete', 'indicator', 'alert']) {
    assert.equal(classifyOperation({ type }).mutating, true, type);
  }
  // Bilinmeyen eylem fail-closed kalır.
  assert.equal(classifyOperation({ type: 'bilinmeyen_eylem' }).mutating, true);
});
