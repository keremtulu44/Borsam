import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveStyle, applyStylePatch, presetStyle, objectTreeRows } from '../src/drawing-style.js';
import { normalizeDrawingSpec } from '../src/drawing-model.js';

test('style resolver maps controls and reports unsupported capability instead of silently applying it', () => {
  const base = normalizeDrawingSpec({ type: 'trendline', anchors: [], style: { lineColor: '#111111' } });
  const result = resolveStyle(base, {
    color: '#22c55e', width: 4, opacity: 0.3, label: 'Destek', font: 'Roboto',
    zIndex: 42, visible: false, unknown: true,
  }, { fontFamily: false });
  assert.equal(result.style.lineColor, '#22c55e');
  assert.equal(result.style.lineWidth, 4);
  assert.equal(result.style.fillOpacity, 0.3);
  assert.equal(result.text.value, 'Destek');
  assert.equal(result.zIndex, 42);
  assert.equal(result.visible, false);
  assert.ok(result.unsupported.includes('font'));
  assert.ok(result.unsupported.includes('unknown'));
  assert.equal('fontFamily' in result.text, false);
});

test('applyStylePatch returns canonical drawing and named presets are independent copies', () => {
  const base = normalizeDrawingSpec({ id: 'd1', type: 'box', anchors: [] });
  const result = applyStylePatch(base, { style: presetStyle('destek'), locked: true });
  assert.equal(result.drawing.style.lineColor, '#22c55e');
  assert.equal(result.drawing.locked, true);
  const a = presetStyle('trend'); a.lineColor = '#000000';
  assert.notEqual(presetStyle('trend').lineColor, '#000000');
});

test('drawing-only z-order warns without disabling ordering; invalid colors and empty labels are explicit', () => {
  const base = normalizeDrawingSpec({ type: 'box', anchors: [] });
  const result = resolveStyle(base, { zIndex: 42 }, { drawingDepth: false });
  assert.equal(result.zIndex, 42);
  assert.deepEqual(result.warnings, ['zIndex drawing-only']);
  const invalid = resolveStyle(base, { lineColor: 'not-a-color', text: { value: '' } });
  assert.ok(invalid.errors.some((item) => item.code === 'invalid_color'));
  assert.ok(invalid.errors.some((item) => item.code === 'empty_label'));
  const blank = resolveStyle(base, { zIndex: '', fillOpacity: null });
  assert.ok(blank.errors.some((item) => item.code === 'invalid_z_index'));
  assert.ok(blank.errors.some((item) => item.code === 'invalid_fill_opacity'));
});

test('object tree exposes owner as text, not color-only meaning', () => {
  const rows = objectTreeRows([
    { id: 'u', type: 'box', text: { value: 'Kullanıcı nesnesi' }, meta: { owner: 'user' }, zIndex: 2 },
    { id: 'a', type: 'trendline', meta: { owner: 'ai' }, zIndex: 3 },
  ]);
  assert.equal(rows[0].ownerLabel, 'AI');
  assert.equal(rows[1].ownerLabel, 'Kullanıcı');
  assert.ok(rows.every((row) => typeof row.ownerLabel === 'string' && row.ownerLabel.length));
});
