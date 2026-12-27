import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DrawingStyleController, groupedDocument, normalizeDrawingTemplates,
  templateSettings, ungroupedDocument,
} from '../src/drawing-style-ui.js';
import { DrawingTransactionManager } from '../src/drawing-transaction.js';
import { VelaDrawingAdapter } from '../src/drawing-runtime.js';

const clone = (value) => value == null ? value : structuredClone(value);
const scope = 'BIST:THYAO#D';

function fakeVela(initialDrawings, initialGroups = []) {
  let document = { version: 1, drawings: clone(initialDrawings), groups: clone(initialGroups) };
  const undoStack = [];
  const listeners = new Map();
  const ghosts = [];
  const emit = (event, payload) => {
    for (const fn of listeners.get(event) ?? []) fn(payload);
  };
  const record = () => {
    undoStack.push(clone(document));
    if (undoStack.length > 100) undoStack.shift();
  };
  const apply = (drawing, patch) => {
    const next = { ...drawing, ...clone(patch) };
    if (patch.style) next.style = { ...drawing.style, ...clone(patch.style) };
    if (patch.text !== undefined) next.text = patch.text ? clone(patch.text) : undefined;
    return next;
  };
  const store = {
    all: () => clone(document.drawings),
    toJSON: () => clone(document),
    update(id, patch) {
      const index = document.drawings.findIndex((item) => item.id === id);
      if (index < 0) return;
      record();
      document.drawings[index] = apply(document.drawings[index], patch);
      emit('drawing:edited', { id });
    },
    updateMany(patches) {
      record();
      for (const { id, patch } of patches) {
        const index = document.drawings.findIndex((item) => item.id === id);
        if (index >= 0) {
          document.drawings[index] = apply(document.drawings[index], patch);
          emit('drawing:edited', { id });
        }
      }
    },
    removeMany(ids) {
      const removed = new Set(ids);
      if (!document.drawings.some((item) => removed.has(item.id))) return;
      record();
      document.drawings = document.drawings.filter((item) => !removed.has(item.id));
      for (const id of removed) emit('drawing:removed', { id });
    },
    groups: () => clone(document.groups ?? []),
    setGroups(groups) { document.groups = clone(groups); emit('drawing:groups', { groups: clone(groups) }); },
    select() {},
    setExternalGhost(doc) { ghosts.push(clone(doc)); },
    setExternalDrag() {},
    undo() {
      const previous = undoStack.pop();
      if (!previous) return;
      document = previous;
      emit('drawing:history', { action: 'undo' });
    },
    canUndo: () => undoStack.length > 0,
  };
  const chart = {
    drawings: store,
    renderer: { capabilities: { drawingDepth: true } },
    on(event, fn) {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
      return () => listeners.set(event, (listeners.get(event) ?? []).filter((item) => item !== fn));
    },
  };
  return { chart, store, ghosts, get document() { return clone(document); } };
}

function fixture(initialDrawings, initialGroups = []) {
  const vela = fakeVela(initialDrawings, initialGroups);
  let metadata = Object.fromEntries(initialDrawings.map((drawing) => [drawing.id, { owner: 'user', source: 'manual' }]));
  const auto = { owned: {}, vectorObjects: [] };
  const adapter = new VelaDrawingAdapter({
    getChart: () => vela.chart,
    getAuto: () => auto,
    getScopeKey: () => scope,
    getMetadata: () => metadata,
    setMetadata: (value) => { metadata = value; },
    onPersist: () => {},
  });
  let persists = 0;
  const transaction = new DrawingTransactionManager({
    capture: (key) => adapter.capture(key),
    restore: (key, snapshot, context) => adapter.restore(key, snapshot, context),
    persist: async (key, payload, context) => { persists += 1; return adapter.persist(key, payload, context); },
    verify: (context, report) => adapter.verify(context, report),
    getScope: () => scope,
  });
  const controller = new DrawingStyleController({
    getDrawings: () => adapter.canonicalDrawings(),
    getGroups: () => adapter.groups(),
    transaction,
    applyPatches: (patches) => adapter.applyPatches(patches),
    removeDrawings: (ids) => adapter.removeMany(ids),
    setGroups: (groups) => adapter.setGroups(groups),
    selectDrawing: (ids) => adapter.select(ids),
    preview: {
      current: null,
      show(specs, options) { this.current = { specs: clone(specs), options }; return this.current; },
      cancel() { this.current = null; return { cancelled: true }; },
    },
    getScopeKey: () => scope,
  });
  return { vela, adapter, controller, transaction, auto, get metadata() { return metadata; }, get persists() { return persists; } };
}

const box = (id, extra = {}) => ({
  id, type: 'box', paneId: 'price', anchors: [{ time: 1, price: 100 }, { time: 2, price: 110 }],
  style: { lineColor: '#111111', lineWidth: 2, lineStyle: 'solid' },
  locked: false, visible: true, zIndex: 10, createdAt: 1, props: { extend: true }, ...extra,
});

test('style draft/preview is non-persistent; apply is one transaction and preserves geometry/metadata', async () => {
  const f = fixture([box('d1')]);
  f.controller.select('d1');
  f.controller.patch({ style: { lineColor: '#22c55e', lineWidth: 4 }, text: { value: 'Destek', bold: true } });
  assert.equal(f.vela.store.all()[0].style.lineColor, '#111111');
  assert.equal(f.persists, 0);
  await f.controller.showPreview();
  assert.equal(f.vela.ghosts.length, 0, 'controller preview adapter is injected; Vela ghost is not called directly');
  await f.controller.apply();
  const drawing = f.vela.store.all()[0];
  assert.equal(drawing.style.lineColor, '#22c55e');
  assert.equal(drawing.style.lineWidth, 4);
  assert.equal(drawing.text.value, 'Destek');
  assert.deepEqual(drawing.anchors, box('d1').anchors);
  assert.deepEqual(drawing.props, { extend: true });
  assert.equal(f.metadata.d1.owner, 'user');
  assert.equal(f.persists, 1);
});

test('a new draft patch invalidates the active ghost without persistent writes', async () => {
  const f = fixture([box('d1')]);
  f.controller.select('d1');
  f.controller.patch({ style: { lineColor: '#22c55e' } });
  await f.controller.showPreview();
  assert.ok(f.controller.preview.current);
  f.controller.patch({ style: { lineWidth: 5 } });
  assert.equal(f.controller.preview.current, null);
  assert.equal(f.persists, 0);
});

test('cancel restores draft and locked objects fail closed until explicit unlock', async () => {
  const f = fixture([box('locked', { locked: true })]);
  f.controller.select('locked');
  assert.throws(() => f.controller.patch({ style: { lineColor: '#22c55e' } }), /kilit/i);
  f.controller.patch({ locked: false });
  f.controller.cancel();
  assert.equal(f.controller.draft.locked, true);
  await f.controller.toggleLocked('locked');
  assert.equal(f.vela.store.all()[0].locked, false);
  f.controller.patch({ style: { lineColor: '#22c55e' } });
  assert.equal(f.controller.draft.style.lineColor, '#22c55e');
});

test('invalid drafts fail closed and dirty selection changes cannot discard them', async () => {
  const f = fixture([box('d1'), box('d2')]);
  f.controller.select('d1');
  const invalid = f.controller.patch({ style: { lineColor: 'not-a-color' } });
  assert.ok(invalid.errors.some((item) => item.code === 'invalid_color'));
  await assert.rejects(() => f.controller.apply(), /uygulanmadı/i);
  assert.equal(f.persists, 0);
  assert.throws(() => f.controller.select('d2'), /draft/i);
  f.controller.cancel();
  f.controller.select('d2');
  assert.equal(f.controller.selectedId, 'd2');
});

test('apply verifies requested values instead of accepting a Vela no-op', async () => {
  const f = fixture([box('d1')]);
  f.controller.select('d1');
  f.controller.patch({ style: { lineColor: '#22c55e' } });
  f.vela.store.update = () => {};
  await assert.rejects(() => f.controller.apply(), /stil\/nesne alanları/i);
  assert.equal(f.vela.store.all()[0].style.lineColor, '#111111');
});

test('apply fails closed when the required update adapter is missing', async () => {
  const single = fixture([box('d1')]);
  single.controller.applyPatches = null;
  single.controller.applyPatch = null;
  single.controller.select('d1');
  single.controller.patch({ style: { lineColor: '#22c55e' } });
  await assert.rejects(() => single.controller.apply(), /update_unsupported|güncelleme API/i);
  assert.equal(single.persists, 0);

  const batch = fixture([box('d1'), box('d2')]);
  batch.controller.applyPatches = null;
  batch.controller.selectMany(['d1', 'd2']);
  batch.controller.patch({ style: { lineColor: '#22c55e' } });
  await assert.rejects(() => batch.controller.apply(), /toplu update API/i);
  assert.equal(batch.persists, 0);
});

test('object actions also reject a Vela no-op instead of reporting success', async () => {
  const f = fixture([box('d1')]);
  f.controller.select('d1');
  f.vela.store.update = () => {};
  await assert.rejects(() => f.controller.toggleVisible('d1'), /stil\/nesne alanları/i);
  assert.equal(f.vela.store.all()[0].visible, true);
});

test('dirty drafts block object actions instead of silently discarding them', async () => {
  const f = fixture([box('d1')]);
  f.controller.select('d1');
  f.controller.patch({ style: { lineColor: '#22c55e' } });
  await assert.rejects(() => f.controller.toggleVisible('d1'), /draft/i);
  assert.equal(f.persists, 0);
  f.controller.cancel();
  await f.controller.toggleVisible('d1');
  assert.equal(f.vela.store.all()[0].visible, false);
});

test('multi-select object actions use one transaction and group membership is exclusive', async () => {
  const f = fixture([box('d1'), box('d2', { zIndex: 20 })], [{ id: 'old', name: 'Eski', ids: ['d1', 'd2'] }]);
  f.controller.selectMany(['d1', 'd2']);
  const groupResult = await f.controller.groupSelected('Teknik', ['d1', 'd2']);
  assert.match(groupResult.warning, /undo history/i);
  assert.equal(f.vela.document.groups.length, 2);
  assert.deepEqual(f.vela.document.groups.at(-1).ids.sort(), ['d1', 'd2']);
  assert.deepEqual(f.vela.document.groups[0].ids, []);
  await f.controller.ungroupSelected(['d1']);
  assert.deepEqual(f.vela.document.groups.at(-1).ids, ['d2']);
  await f.controller.deleteSelected(['d2']);
  assert.deepEqual(f.vela.store.all().map((item) => item.id), ['d1']);
});

test('destroy cancels a dirty draft before clearing panel state', () => {
  const f = fixture([box('d1')]);
  f.controller.select('d1');
  f.controller.patch({ style: { lineColor: '#22c55e' } });
  let cancellations = 0;
  const cancel = f.controller.cancel.bind(f.controller);
  f.controller.cancel = () => { cancellations += 1; return cancel(); };
  f.controller.destroy();
  assert.equal(cancellations, 1);
  assert.equal(f.controller.selectedIds.length, 0);
  assert.equal(f.persists, 0);
});

test('non-manual preference writes fail closed without a proposal transaction adapter', async () => {
  const f = fixture([box('d1')]);
  f.controller.select('d1');
  f.controller.source = 'mcp';
  f.controller.proposal = { id: 'p1' };
  f.controller.assertAllowed = () => true;
  await assert.rejects(() => f.controller.saveTemplate('Teknik'), /transaction adapter/i);
  await assert.rejects(() => f.controller.setTheme('light'), /transaction adapter/i);
});

test('adapter whitelist prevents anchors/props/meta patch and uses updateMany for batches', () => {
  const f = fixture([box('d1'), box('d2')]);
  const metadata = { d1: { owner: 'ai', proposalId: 'p1' }, d2: { owner: 'user' } };
  const adapter = new VelaDrawingAdapter({
    getChart: () => f.vela.chart,
    getScopeKey: () => scope,
    getMetadata: () => metadata,
  });
  adapter.applyPatches([
    { id: 'd1', patch: { style: { lineColor: '#abcdef' }, anchors: [{ time: 999, price: 999 }], props: { extend: false }, meta: { owner: 'user' } } },
    { id: 'd2', patch: { visible: false } },
  ]);
  const [first, second] = f.vela.store.all();
  assert.equal(first.style.lineColor, '#abcdef');
  assert.deepEqual(first.anchors, box('d1').anchors);
  assert.deepEqual(first.props, { extend: true });
  assert.equal(metadata.d1.owner, 'ai');
  assert.equal(second.visible, false);
});

test('template controller methods call injected native callbacks without shadowing', async () => {
  const f = fixture([box('d1')]);
  const calls = [];
  f.controller.saveTemplateCallback = async (...args) => { calls.push(['save', ...args]); };
  f.controller.deleteTemplateCallback = async (...args) => { calls.push(['delete', ...args]); };
  f.controller.select('d1');
  await f.controller.saveTemplate('Teknik');
  await f.controller.deleteTemplate('Teknik');
  assert.equal(calls[0][0], 'save');
  assert.equal(calls[0][1], 'box');
  assert.equal(calls[0][2], 'Teknik');
  assert.deepEqual(calls[1], ['delete', 'box', 'Teknik']);
});

test('template and group helpers keep Vela-compatible shapes and reject geometry/props in new templates', () => {
  const drawing = box('d1', { text: { value: 'X', size: 'normal', hAlign: 'center', vAlign: 'center' } });
  const settings = templateSettings(drawing);
  assert.deepEqual(Object.keys(settings).sort(), ['style', 'text']);
  assert.equal('anchors' in settings, false);
  assert.equal('props' in settings, false);
  const templates = normalizeDrawingTemplates([{ type: 'box', name: '  Teknik  ', settings }, { type: 'box', name: 'Teknik', settings }]);
  assert.equal(templates.length, 1);
  assert.equal(templates[0].name, 'Teknik');
  const grouped = groupedDocument([{ id: 'g', name: 'Eski', ids: ['d1', 'd2'] }], ['d1'], 'Yeni', () => 'g2');
  assert.deepEqual(grouped[0].ids, ['d2']);
  assert.deepEqual(grouped[1], { id: 'g2', name: 'Yeni', ids: ['d1'] });
  assert.deepEqual(ungroupedDocument(grouped, ['d1'])[1].ids, []);
});
