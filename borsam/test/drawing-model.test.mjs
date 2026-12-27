import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDrawingSpec, patchDrawingSpec, drawingErrors, toVelaPayload, normalizeColor,
  assertDrawingMutationAllowed, newDrawingIds,
} from '../src/drawing-model.js';

test('canonical drawing keeps anchors/native text and app-side ownership metadata', () => {
  const spec = normalizeDrawingSpec({
    type: 'trendline', anchors: [{ bar: 2, price: '101.5' }],
    style: { lineWidth: 3, fillOpacity: 2 }, text: { value: 'Trend', bold: true },
  }, { owner: 'ai', source: 'chat', proposalId: 'pr1', transactionId: 'tx1' });
  assert.equal(spec.anchors[0].price, 101.5);
  assert.equal(spec.style.fillOpacity, 1);
  assert.equal(spec.text.value, 'Trend');
  assert.equal(spec.meta.owner, 'ai');
  assert.equal(spec.meta.proposalId, 'pr1');
  assert.equal(spec.meta.transactionId, 'tx1');
  assert.equal('meta' in toVelaPayload(spec), false);
  assert.deepEqual(drawingErrors(spec), []);
});

test('style patch preserves unknown legacy fields and validates limits', () => {
  const base = normalizeDrawingSpec({ type: 'box', anchors: [], style: { lineColor: '#fff' }, custom: { x: 1 } });
  const next = patchDrawingSpec(base, { style: { lineWidth: -2, lineColor: 'not-a-color' }, text: { value: 'x'.repeat(201) } });
  assert.equal(next.custom.x, 1);
  assert.equal(next.style.lineWidth, 0.5);
  assert.ok(drawingErrors(next).includes('label_too_long'));
});

test('color parser accepts native CSS forms and rejects malformed values', () => {
  for (const value of ['#fff', '#1234', '#112233', '#11223344', 'rgb(1, 2, 3)', 'rgba(1, 2, 3, .5)', 'rgb(1 2 3 / 50%)', 'hsl(120, 50%, 50%)', 'hsl(120 50% 50% / .5)']) {
    assert.equal(normalizeColor(value, null), value, value);
  }
  for (const value of ['#12', '#12345', '#1234567', 'rgb(foo)', 'rgb(1, 2)', 'hsl(nope)', 'not-a-color']) {
    assert.equal(normalizeColor(value, null), null, value);
  }
});

test('AI/MCP cannot mutate user or legacy objects and proposal ownership is checked', () => {
  const user = normalizeDrawingSpec({ id: 'u1', type: 'trendline', anchors: [] }, { owner: 'user' });
  assert.throws(() => assertDrawingMutationAllowed(user, { source: 'mcp' }), /kullanıcı/i);
  const ai = normalizeDrawingSpec({ id: 'a1', type: 'trendline', anchors: [], meta: { owner: 'ai', proposalId: 'pr1' } });
  assert.equal(assertDrawingMutationAllowed(ai, { source: 'mcp', proposalId: 'pr1' }), true);
  assert.throws(() => assertDrawingMutationAllowed(ai, { source: 'mcp', proposalId: 'pr2' }), /farklı/i);
});

test('newDrawingIds ignores pre-existing IDs during append rollback', () => {
  const before = [{ id: 'old' }];
  const after = [{ id: 'old' }, { id: 'new1' }, { id: 'new2' }];
  assert.deepEqual(newDrawingIds(before, after).sort(), ['new1', 'new2']);
});
