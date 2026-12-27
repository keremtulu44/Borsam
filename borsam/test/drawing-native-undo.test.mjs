import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoDraw } from '../src/draw.js';

const autoWithUndo = (undo) => new AutoDraw(() => ({ drawings: { undo } }));

test('AutoDraw.undo propagates Vela {ok:false} instead of reporting success', () => {
  const auto = autoWithUndo(() => ({ ok: false, error: 'history boş', code: 'undo_empty' }));
  assert.deepEqual(auto.undo(), { ok: false, undo: false, error: 'history boş', code: 'undo_empty' });
});

test('AutoDraw.undo fail-closed for false, missing API, and thrown native errors', () => {
  assert.equal(autoWithUndo(() => false).undo().ok, false);
  assert.equal(new AutoDraw(() => ({ drawings: {} })).undo().ok, false);
  const thrown = autoWithUndo(() => { throw new Error('native undo failed'); }).undo();
  assert.equal(thrown.ok, false);
  assert.match(thrown.error, /native undo failed/);
});

test('AutoDraw.undo preserves successful native result details', () => {
  const result = autoWithUndo(() => ({ ok: true, undone: 1 })).undo();
  assert.equal(result.ok, true);
  assert.equal(result.undo, true);
  assert.equal(result.undone, 1);
});
