import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DrawingPreview, previewSummary } from '../src/drawing-preview.js';

test('preview show/cancel calls only ghost adapter and never persistent drawing APIs', () => {
  const events = [];
  const preview = new DrawingPreview({
    show: (specs, meta) => events.push(['show', specs, meta]),
    hide: (old) => events.push(['hide', old]),
    thumbnail: () => 'data:image/jpeg;base64,preview',
    onChange: (value) => events.push(['change', value]),
  });
  const shown = preview.show([{ type: 'trendline', anchors: [{ time: 1, price: 100 }] }], { scopeKey: 'BIST:THYAO#D', proposalId: 'pr1' });
  assert.equal(shown.persistent, false);
  assert.equal(preview.active, true);
  assert.equal(preview.thumbnail(), 'data:image/jpeg;base64,preview');
  assert.equal(previewSummary(shown).count, 1);
  const result = preview.cancel();
  assert.equal(result.cancelled, true);
  assert.equal(preview.active, false);
  assert.equal(events.filter(([name]) => name === 'show').length, 1);
  assert.equal(events.filter(([name]) => name === 'hide').length, 1);
  assert.equal(events.some(([name]) => /keep|fromJSON|remove|clear/.test(name)), false);
});

test('unsupported ghost capability is reported and does not become an active preview', () => {
  const preview = new DrawingPreview({ show: () => ({ supported: false, reason: 'ghost_unsupported' }) });
  const shown = preview.show([{ type: 'box', anchors: [] }], { scopeKey: 'BIST:THYAO#D' });
  assert.equal(shown.supported, false);
  assert.equal(shown.reason, 'ghost_unsupported');
  assert.equal(preview.active, false);
  assert.equal(preview.thumbnail(), null);
});

test('scope invalidation and replacement clean up previous ghost', () => {
  const hidden = [];
  const preview = new DrawingPreview({ hide: (old) => hidden.push(old.scopeKey) });
  preview.show([{ type: 'box', anchors: [] }], { scopeKey: 'BIST:THYAO#D' });
  preview.show([{ type: 'box', anchors: [] }], { scopeKey: 'BIST:THYAO#15' });
  assert.deepEqual(hidden, ['BIST:THYAO#D']);
  const invalidated = preview.invalidate('BIST:GARAN#D');
  assert.equal(invalidated.invalidated, false);
  assert.equal(preview.active, true);
  assert.equal(preview.invalidate('BIST:THYAO#15').invalidated, true);
  assert.equal(preview.active, false);
});
