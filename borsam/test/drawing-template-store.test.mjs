import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DrawingTemplateStore, DRAWING_TEMPLATE_NAME_MAX, templateSettingsApplied,
} from '../src/drawing-template-store.js';

const clone = (value) => value == null ? value : structuredClone(value);
const settings = { style: { lineColor: '#112233', lineWidth: 2 }, text: { value: 'Destek', bold: true } };

function fixture(overrides = {}) {
  let native = {};
  const localWrites = [];
  const store = new DrawingTemplateStore({
    loadLocal: () => [],
    saveLocal: (value) => { localWrites.push(clone(value)); },
    getNative: () => clone(native),
    nativeAvailable: () => true,
    saveNative: (type, name, value) => {
      native = { ...native, [type]: [{ name, settings: { ...value, style: { ...value.style, velaDefault: true } } }] };
    },
    removeNative: (type, name) => {
      native = { ...native, [type]: (native[type] ?? []).filter((item) => item.name !== name) };
      if (!native[type].length) delete native[type];
    },
    replaceNative: (value) => { native = clone(value); },
    now: () => 123,
    ...overrides,
  });
  return { store, localWrites, get native() { return clone(native); }, set native(value) { native = clone(value); } };
}

const rejectsCode = (promise, code) => assert.rejects(promise, (error) => error.code === code);

test('template store verifies native values, permits Vela defaults, then writes local backup', async () => {
  const f = fixture();
  const result = await f.store.save('box', 'Teknik', settings);
  assert.equal(result.native, true);
  assert.equal(f.localWrites.length, 1);
  assert.equal(f.localWrites[0][0].name, 'Teknik');
  assert.equal(f.localWrites[0][0].updatedAt, 123);
  assert.equal(f.store.list()[0].settings.style.velaDefault, true);
  assert.equal(templateSettingsApplied(settings, f.native.box[0].settings), true);
});

test('silent Vela save no-op rolls back and never writes localStorage', async () => {
  const f = fixture({ saveNative: () => {} });
  await rejectsCode(f.store.save('box', 'Teknik', settings), 'template_save_not_applied');
  assert.equal(f.localWrites.length, 0);
  assert.deepEqual(f.native, {});
});

test('missing native APIs and Vela-overlong names fail before any write', async () => {
  const missing = fixture({ nativeAvailable: () => false });
  await rejectsCode(missing.store.save('box', 'Teknik', settings), 'template_save_unsupported');
  assert.equal(missing.localWrites.length, 0);

  const long = fixture();
  await rejectsCode(long.store.save('box', 'x'.repeat(DRAWING_TEMPLATE_NAME_MAX + 1), settings), 'template_name_too_long');
  assert.equal(long.localWrites.length, 0);
});

test('failed native delete rolls back and preserves local backup', async () => {
  const f = fixture({ removeNative: () => {} });
  f.native = { box: [{ name: 'Teknik', settings }] };
  await rejectsCode(f.store.remove('box', 'Teknik'), 'template_delete_not_applied');
  assert.equal(f.localWrites.length, 0);
  assert.equal(f.native.box[0].name, 'Teknik');
});

test('partial native delete errors restore the snapshot before rethrowing', async () => {
  let f;
  f = fixture({
    removeNative: () => { f.native = {}; throw new Error('partial delete'); },
  });
  f.native = { box: [{ name: 'Teknik', settings }] };
  await assert.rejects(f.store.remove('box', 'Teknik'), /partial delete/);
  assert.equal(f.native.box[0].name, 'Teknik');
  assert.equal(f.localWrites.length, 0);
});

test('an unverified native rollback is reported as rollback failure', async () => {
  let f;
  f = fixture({
    saveNative: () => { f.native = { box: [{ name: 'Teknik', settings: { style: { lineColor: '#000000' } } }] }; },
    replaceNative: () => {},
  });
  await rejectsCode(f.store.save('box', 'Teknik', settings), 'template_save_rollback_failed');
  assert.equal(f.localWrites.length, 0);
});

test('requested template fields missing after Vela sanitization are not accepted', () => {
  assert.equal(templateSettingsApplied(settings, { style: { lineColor: '#112233' }, text: { value: 'Destek' } }), false);
  assert.equal(templateSettingsApplied(settings, { style: { lineColor: '#112233', lineWidth: 2 }, text: { value: 'Destek', bold: true, extra: 1 } }), true);
});
