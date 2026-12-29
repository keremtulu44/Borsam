import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawing } from '@luxalgo/vela';
import { BorsamTouchDrawings } from '../src/touch-drawings.js';

const projector = {
  xOf: (time) => time,
  yOf: (price) => price,
  pxToPoint: (x, y) => ({ time: x, price: y }),
};

function harness({ locked = false, withDrawing = true, type = 'trendline' } = {}) {
  const drawings = withDrawing ? [createDrawing(type, {
    paneId: 'price',
    anchors: [{ time: 0, price: 0 }, { time: 100, price: 100 }],
  }).serialize()] : [];
  if (locked && drawings[0]) drawings[0].locked = true;
  const updates = [];
  const selections = [];
  const chart = {
    drawings: {
      all: () => drawings,
      select: (ids) => selections.push(ids),
      setTool: () => {},
      setExternalGhost: () => {},
      setExternalDrag: () => {},
      toolDefaults: () => ({}),
      update: (id, patch) => {
        const current = drawings.find((drawing) => String(drawing.id) === String(id));
        assert.ok(current, 'updated drawing must exist');
        Object.assign(current, patch);
        updates.push({ id: String(id), patch: structuredClone(patch) });
      },
      add: (type, init) => {
        const created = createDrawing(type, init);
        drawings.push(created.serialize());
        return created;
      },
    },
  };
  const selected = [];
  const touch = new BorsamTouchDrawings({
    chart,
    host: {},
    projector: () => projector,
    onSelect: (id) => selected.push(id),
  });
  return { touch, drawings, updates, selections, selected };
}

test('touch drawing drag and handle resize commit through the public update API', () => {
  const dragged = harness();
  assert.equal(dragged.touch.pointerDownAt(50, 50, { pointerType: 'mouse' }), true);
  assert.equal(dragged.touch.gesture.kind, 'drag');
  dragged.touch.pointerMoveAt(60, 65, { pointerType: 'mouse' });
  dragged.touch.pointerUpAt(60, 65, { pointerType: 'mouse' });
  assert.equal(dragged.updates.length, 1);
  assert.notDeepEqual(dragged.drawings[0].anchors, [{ time: 0, price: 0 }, { time: 100, price: 100 }]);

  // Tutamaçlar artık yalnız seçili nesnede görünür: önce dokun(seç), sonra tutamaçtan büyüt.
  const resized = harness();
  assert.equal(resized.touch.pointerDownAt(0, 0, { pointerType: 'mouse' }), true);
  assert.equal(resized.touch.gesture.kind, 'drag');
  assert.deepEqual(resized.touch.selectedIds, [String(resized.drawings[0].id)]);
  resized.touch.pointerUpAt(0, 0, { pointerType: 'mouse' });
  assert.equal(resized.touch.pointerDownAt(0, 0, { pointerType: 'mouse' }), true);
  assert.equal(resized.touch.gesture.kind, 'resize');
  resized.touch.pointerMoveAt(10, 15, { pointerType: 'mouse' });
  resized.touch.pointerUpAt(10, 15, { pointerType: 'mouse' });
  assert.equal(resized.updates.length, 1);
  assert.deepEqual(resized.drawings[0].anchors[0], { time: 10, price: 15 });
});

test('locked drawings can be selected but cannot be dragged or resized', () => {
  const { touch, drawings, updates, selections } = harness({ locked: true });
  const before = structuredClone(drawings[0]);
  const notices = [];
  touch.onNotice = (kind, message) => notices.push({ kind, message });
  assert.equal(touch.pointerDownAt(50, 50, { pointerType: 'mouse' }), false);
  assert.equal(touch.gesture, null);
  assert.deepEqual(touch.selectedIds, [String(before.id)]);
  assert.deepEqual(selections.at(-1), [String(before.id)]);
  // Sessiz kalmak yerine neden taşınamadığı açıklanır.
  assert.equal(notices.at(-1)?.kind, 'locked');
  touch.pointerMoveAt(70, 80, { pointerType: 'mouse' });
  touch.pointerUpAt(70, 80, { pointerType: 'mouse' });
  assert.deepEqual(drawings[0], before);
  assert.equal(updates.length, 0);
});

test('brush drawings expose a Borsam scale handle without changing native handles', () => {
  for (const type of ['freehand', 'highlighter']) {
    const { touch, drawings, updates } = harness({ type });
    const id = String(drawings[0].id);
    touch.select(id, { open: false });
    const drawing = touch.liveDrawing(id);
    assert.deepEqual(drawing.handlePoints(projector), []);
    const handle = touch.customScaleHandle(drawing, projector);
    assert.ok(handle, `${type} must have a custom scale handle`);
    assert.equal(touch.hitTest(handle.x, handle.y, 10)?.handle, -2);
    assert.equal(touch.pointerDownAt(handle.x, handle.y, { pointerType: 'mouse' }), true);
    assert.equal(touch.gesture.kind, 'resize');
    assert.equal(touch.gesture.handle, -2);
    const before = structuredClone(drawings[0].anchors);
    touch.pointerMoveAt(handle.x + 20, handle.y + 30, { pointerType: 'mouse' });
    touch.pointerUpAt(handle.x + 20, handle.y + 30, { pointerType: 'mouse' });
    assert.equal(updates.length, 1);
    assert.notDeepEqual(drawings[0].anchors, before);
  }
});

test('two click anchors create one finite trendline through the drawing store', () => {
  const { touch, drawings } = harness({ withDrawing: false });
  touch.arm('trendline');
  touch.pointerDownAt(10, 20, { pointerType: 'touch' });
  touch.pointerUpAt(10, 20, { pointerType: 'touch' });
  assert.ok(touch.draft, 'first click must keep a multi-anchor draft open');
  touch.pointerDownAt(30, 40, { pointerType: 'touch' });
  touch.pointerUpAt(30, 40, { pointerType: 'touch' });
  assert.equal(drawings.length, 1);
  assert.equal(drawings[0].type, 'trendline');
  assert.deepEqual(drawings[0].anchors, [{ time: 10, price: 20 }, { time: 30, price: 40 }]);
  assert.equal(touch.activeTool, null);
  assert.equal(touch.draft, null);
});
