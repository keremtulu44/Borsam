import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertDrawingOperationAllowed, tagNewDrawingMetadata, VelaDrawingAdapter,
} from '../src/drawing-runtime.js';

const user = { id: 'user-1', type: 'box', anchors: [], style: {} };
const assistant = { id: 'ai-1', type: 'trendline', anchors: [], style: {}, meta: { owner: 'ai', proposalId: 'pr1' } };

test('AI/MCP drawing ownership rejects user, legacy and other-proposal objects', () => {
  assert.throws(() => assertDrawingOperationAllowed({ method: 'delete_drawings', params: { ids: ['user-1'] } }, {
    drawings: [user], source: 'mcp', proposalId: 'pr1',
  }), /kullanıcı/i);
  assert.throws(() => assertDrawingOperationAllowed({ method: 'delete_drawings', params: { ids: ['ai-1'] } }, {
    drawings: [assistant], source: 'mcp', proposalId: 'pr2',
  }), /farklı/i);
  assert.equal(assertDrawingOperationAllowed({ method: 'delete_drawings', params: { ids: ['ai-1'] } }, {
    drawings: [assistant], source: 'mcp', proposalId: 'pr1',
  }), true);
});

test('style, visibility, lock, z-order and group operations cannot bypass ownership checks', () => {
  const operations = [
    { type: 'style', id: 'user-1', params: { style: { lineColor: '#fff' } } },
    { type: 'visibility', id: 'user-1', params: { visible: false } },
    { type: 'lock', id: 'user-1', params: { locked: true } },
    { type: 'zorder', id: 'user-1', params: { zIndex: 4 } },
    { type: 'group', ids: ['user-1'], params: { ids: ['user-1'] } },
  ];
  for (const operation of operations) {
    assert.throws(() => assertDrawingOperationAllowed(operation, {
      drawings: [user, assistant], source: 'mcp', proposalId: 'pr1',
    }), /kullanıcı/i);
  }
  assert.equal(assertDrawingOperationAllowed({ type: 'style', id: 'ai-1', params: { style: {} } }, {
    drawings: [user, assistant], source: 'mcp', proposalId: 'pr1',
  }), true);
  assert.throws(() => assertDrawingOperationAllowed({ type: 'style', params: { all: true } }, {
    drawings: [user, assistant], source: 'mcp', proposalId: 'pr1',
  }), /hedef nesne/i);
  assert.throws(() => assertDrawingOperationAllowed({ type: 'group', params: { ids: [] } }, {
    drawings: [user, assistant], source: 'mcp', proposalId: 'pr1',
  }), /hedef nesne/i);
});

test('metadata tagging considers only newly created IDs, including Set snapshots', () => {
  const metadata = tagNewDrawingMetadata({
    drawings: [user, assistant, { id: 'new-1', type: 'box' }],
    beforeIds: new Set(['user-1', 'ai-1']),
    metadata: {}, owner: 'mcp', source: 'mcp', proposalId: 'pr3', transactionId: 'tx3',
  });
  assert.deepEqual(Object.keys(metadata), ['new-1']);
  assert.equal(metadata['new-1'].proposalId, 'pr3');
});

function fakeHistoryChart(initial) {
  let current = structuredClone(initial);
  let groups = [];
  let fromJsonCalls = 0;
  const listeners = new Map();
  const undoStack = [];
  const redoStack = [];
  const doc = () => ({ version: 1, drawings: structuredClone(current), ...(groups.length ? { groups: structuredClone(groups) } : {}) });
  const emit = (event, payload) => {
    for (const fn of listeners.get(event) ?? []) fn(payload);
  };
  const record = () => {
    undoStack.push(doc());
    redoStack.length = 0;
  };
  const chart = {
    renderer: {
      capabilities: { userDrawings: true },
      userDrawingsPort: { setExternalGhost() {}, setExternalDrag() {} },
    },
    on(event, fn) { return chart.drawings.on(event, fn); },
    drawings: {
      all: () => structuredClone(current),
      toJSON: doc,
      on(event, fn) {
        const list = listeners.get(event) ?? [];
        list.push(fn);
        listeners.set(event, list);
        return () => { listeners.set(event, (listeners.get(event) ?? []).filter((item) => item !== fn)); };
      },
      add(drawing) {
        record();
        current.push(structuredClone(drawing));
        emit('drawing:created', { id: drawing.id });
      },
      removeMany(ids) {
        const removed = new Set(ids);
        if (!current.some((drawing) => removed.has(drawing.id))) return;
        record();
        current = current.filter((drawing) => !removed.has(drawing.id));
        for (const id of removed) emit('drawing:removed', { id });
      },
      undo() {
        if (!undoStack.length) return;
        redoStack.push(doc());
        const previous = undoStack.pop();
        current = structuredClone(previous.drawings);
        groups = structuredClone(previous.groups ?? []);
        emit('drawing:history', { action: 'undo' });
      },
      canUndo: () => undoStack.length > 0,
      fromJSON(value) {
        fromJsonCalls += 1;
        current = structuredClone(value.drawings ?? []);
        emit('drawing:replaced', { cause: 'load' });
      },
      setGroups(value) { groups = structuredClone(value); emit('drawing:groups', { groups: structuredClone(value) }); },
      setExternalGhost() {},
      setExternalDrag() {},
    },
    get fromJsonCalls() { return fromJsonCalls; },
  };
  return chart;
}

test('ghost capability unwraps RendererControl and fails closed without a real port', () => {
  const port = { setExternalGhost() {} };
  const wrapped = new VelaDrawingAdapter({ getChart: () => ({
    drawings: { setExternalGhost() {}, port },
    renderer: { renderer: { userDrawingsPort: port }, capabilities: { userDrawings: true } },
  }) });
  assert.equal(wrapped.capabilities().ghost, true);
  const noPort = new VelaDrawingAdapter({ getChart: () => ({
    drawings: { setExternalGhost() {} },
    renderer: { renderer: { capabilities: { userDrawings: true } }, capabilities: { userDrawings: true } },
  }) });
  assert.equal(noPort.capabilities().ghost, false);
});

test('Vela adapter uses history-safe undo restore and ghost preview stays non-persistent', async () => {
  let owned = { manual: ['old'] };
  let metadata = { old: { owner: 'user' } };
  let persists = 0;
  let ghosts = 0;
  const chart = fakeHistoryChart([{ id: 'old', type: 'box', anchors: [], style: {} }]);
  const adapter = new VelaDrawingAdapter({
    getChart: () => chart,
    getAuto: () => ({ get owned() { return owned; }, set owned(value) { owned = value; }, vectorObjects: [] }),
    getScopeKey: () => 'BIST:THYAO#D',
    getMetadata: () => metadata,
    setMetadata: (value) => { metadata = value; },
    onPersist: () => { persists += 1; },
  });
  const snapshot = adapter.capture('BIST:THYAO#D');
  chart.drawings.add({ id: 'new', type: 'box', anchors: [], style: {} });
  owned = { ai: ['new'] };
  metadata = { new: { owner: 'ai' } };
  await adapter.restore('BIST:THYAO#D', snapshot, { allowedScopeKeys: new Set(['BIST:THYAO#D']) });
  assert.deepEqual(chart.drawings.all(), snapshot.drawings);
  assert.deepEqual(owned, snapshot.owned);
  assert.deepEqual(metadata, snapshot.metadata);
  assert.equal(chart.fromJsonCalls, 0, "fromJSON history'yi temizlememeli");
  await adapter.persist('BIST:THYAO#D', { snapshot, rolledBack: true });
  assert.equal(persists, 1);
  const originalGhost = chart.drawings.setExternalGhost;
  chart.drawings.setExternalGhost = (doc) => { ghosts += 1; originalGhost(doc); };
  adapter.preview([{ type: 'trendline', anchors: [] }], { scopeKey: 'BIST:THYAO#D' });
  adapter.clearPreview();
  assert.equal(ghosts, 2);
});

test('Vela adapter stops rollback when native undo returns ok:false', async () => {
  const chart = fakeHistoryChart([{ id: 'old', type: 'box', anchors: [], style: {} }]);
  const adapter = new VelaDrawingAdapter({ getChart: () => chart, getScopeKey: () => 'BIST:THYAO#D' });
  const snapshot = adapter.capture('BIST:THYAO#D');
  chart.drawings.add({ id: 'new', type: 'box', anchors: [], style: {} });
  chart.drawings.undo = () => ({ ok: false, error: 'native undo refused', code: 'undo_refused' });
  await assert.rejects(() => adapter.restore('BIST:THYAO#D', snapshot), (error) => error.code === 'rollback_undo_failed');
  assert.equal(chart.drawings.all().length, 2);
});

test('Vela adapter fail-closed on replaced history instead of blind fromJSON rollback', async () => {
  const chart = fakeHistoryChart([{ id: 'old', type: 'box', anchors: [], style: {} }]);
  const adapter = new VelaDrawingAdapter({
    getChart: () => chart,
    getScopeKey: () => 'BIST:THYAO#D',
  });
  const snapshot = adapter.capture('BIST:THYAO#D');
  chart.drawings.fromJSON({ version: 1, drawings: [] });
  await assert.rejects(() => adapter.restore('BIST:THYAO#D', snapshot), /history|replace/i);
  assert.equal(chart.fromJsonCalls, 1);
});
