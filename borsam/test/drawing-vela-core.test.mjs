import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TypedEventBus } from '@luxalgo/vela';
// DrawingController 0.11.5'in public index'inde ihraç edilmiyor; core contract
// test'i için paket içindeki aynı modülü kullanıyoruz.
import { DrawingController } from '../node_modules/@luxalgo/vela/dist/chunk-QOSGU2XS.js';
import { VelaDrawingAdapter } from '../src/drawing-runtime.js';
import { DrawingTransactionManager } from '../src/drawing-transaction.js';
import { DrawingPreview } from '../src/drawing-preview.js';
import { DrawingStyleController, templateSettings } from '../src/drawing-style-ui.js';
import { DrawingTemplateStore } from '../src/drawing-template-store.js';

const scope = 'BIST:THYAO#D';

function realVelaFixture({ ghost = true } = {}) {
  const ghostDocs = [];
  const port = {
    setToolbar() {}, showToolbar() {}, syncDrawings() {}, setActiveTool() {},
    setSelection() {}, openSettings() {}, onDrawingIntent() { return () => {}; },
    ...(ghost ? { setExternalGhost(doc) { ghostDocs.push(doc); } } : {}),
  };
  const renderer = { capabilities: { userDrawings: true, drawingDepth: true }, userDrawingsPort: port };
  const events = new TypedEventBus();
  const drawings = new DrawingController(renderer, events, { toolbar: false });
  const chart = { drawings, renderer, on: events.on.bind(events) };
  let metadata = {};
  let persists = 0;
  const auto = { owned: {}, vectorObjects: [] };
  const adapter = new VelaDrawingAdapter({
    getChart: () => chart, getAuto: () => auto, getScopeKey: () => scope,
    getMetadata: () => metadata, setMetadata: (value) => { metadata = value; },
    onPersist: () => { persists += 1; },
  });
  const transaction = new DrawingTransactionManager({
    capture: (key) => adapter.capture(key), restore: (key, snapshot, context) => adapter.restore(key, snapshot, context),
    persist: async (key, payload, context) => adapter.persist(key, payload, context),
    verify: (context, report) => adapter.verify(context, report), getScope: () => scope,
  });
  const preview = new DrawingPreview({
    show: (specs, options) => adapter.preview(specs, options), hide: () => adapter.clearPreview(),
  });
  const controller = new DrawingStyleController({
    getDrawings: () => adapter.canonicalDrawings(), getGroups: () => adapter.groups(), transaction,
    applyPatches: (patches) => adapter.applyPatches(patches), selectDrawing: (ids) => adapter.select(ids),
    preview, getScopeKey: () => scope,
  });
  return {
    drawings, adapter, controller, ghostDocs,
    get metadata() { return metadata; }, set metadata(value) { metadata = value; },
    get persists() { return persists; },
  };
}

function addBox(fixture, price) {
  const drawing = fixture.drawings.add('box', {
    anchors: [{ time: 1, price }, { time: 2, price: price + 10 }],
    style: { lineColor: price === 100 ? '#111111' : '#222222', lineWidth: 2 }, zIndex: price === 100 ? 10 : 20,
  });
  fixture.metadata[drawing.id] = { owner: 'user', source: 'manual' };
  return drawing;
}

test('real Vela 0.11.5: ghost is non-persistent and batch style apply verifies values and one-step undo', async () => {
  const f = realVelaFixture();
  const first = addBox(f, 100);
  const second = addBox(f, 200);
  const before = f.drawings.all().map((drawing) => structuredClone(drawing));
  f.controller.selectMany([first.id, second.id]);
  f.controller.patch({ style: { lineColor: '#22c55e', lineWidth: 4 }, text: { value: 'Destek', bold: true } });
  assert.deepEqual(f.drawings.all(), before, 'draft kalıcı store yazmamalı');
  const shown = await f.controller.showPreview();
  assert.equal(shown.supported, true);
  assert.equal(shown.partial, true, 'tek ghost seam birden çok nesneyi kısmen gösterir');
  assert.deepEqual(f.drawings.all(), before, 'ghost store/history değişmemeli');
  assert.equal(f.ghostDocs.length, 1);
  const result = await f.controller.apply();
  assert.equal(result.status, 'applied');
  assert.equal(result.report.verified, true);
  const after = f.drawings.all();
  assert.ok(after.every((drawing) => drawing.style.lineColor === '#22c55e'));
  assert.ok(after.every((drawing) => drawing.style.lineWidth === 4));
  assert.equal(f.metadata[first.id].owner, 'user');
  assert.equal(f.persists, 1);
  f.drawings.undo();
  const restored = f.drawings.all();
  assert.equal(restored.find((drawing) => drawing.id === first.id).style.lineColor, '#111111');
  assert.equal(restored.find((drawing) => drawing.id === second.id).style.lineColor, '#222222');
});

test('real Vela 0.11.5: missing optional ghost port is explicit and verified templates round-trip', async () => {
  const f = realVelaFixture({ ghost: false });
  const drawing = addBox(f, 100);
  assert.equal(f.adapter.capabilities().ghost, false);
  const preview = f.adapter.preview([f.adapter.canonicalDrawings()[0]], { scopeKey: scope });
  assert.deepEqual(preview, { supported: false, reason: 'ghost_unsupported' });
  const settings = templateSettings(f.adapter.canonicalDrawings()[0]);
  const localWrites = [];
  const templates = new DrawingTemplateStore({
    loadLocal: () => [], saveLocal: (value) => localWrites.push(structuredClone(value)),
    getNative: () => f.drawings.toolTemplates(), nativeAvailable: () => true,
    saveNative: (...args) => f.drawings.saveToolTemplate(...args),
    removeNative: (...args) => f.drawings.removeToolTemplate(...args),
    replaceNative: (value) => f.drawings.setToolTemplates(value),
  });
  await templates.save('box', 'Teknik', settings);
  assert.equal(f.drawings.toolTemplates().box[0].name, 'Teknik');
  assert.equal(localWrites.length, 1);
  await templates.remove('box', 'Teknik');
  assert.deepEqual(f.drawings.toolTemplates(), {});
  assert.equal(localWrites.length, 2);
  assert.equal(drawing.id, f.drawings.all()[0].id);
});
