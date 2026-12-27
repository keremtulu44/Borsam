import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepEditorOpen } from '../src/keyboard.js';

/** Minimal DOM düğümü: klavye odaklanması ve resize olayını gerçek kodu çalıştırarak test eder. */
function editorFixture() {
  const listeners = new Map();
  const input = {
    matches: () => true,
    closest: () => null,
    getBoundingClientRect: () => ({ top: 300, bottom: 330 }),
    blur() { this.blurCalls = (this.blurCalls ?? 0) + 1; },
  };
  const parent = {
    clientWidth: 300,
    getBoundingClientRect: () => ({ top: 0, bottom: 500 }),
  };
  const host = {
    style: {}, offsetWidth: 300, parentElement: parent,
    getBoundingClientRect: () => ({ width: 300, height: 200 }),
    contains: (node) => node === input,
    addEventListener: (type, fn) => listeners.set(type, fn),
  };
  return { host, input, parent, listeners };
}

function restoreGlobal(key, value) {
  if (value === undefined) delete globalThis[key];
  else globalThis[key] = value;
}

test('keepEditorOpen: klavye yüksekliği odağı dondurur, rotasyonda sabit boyutu zorla kaldırır', () => {
  const oldDocument = globalThis.document;
  const oldAddEventListener = globalThis.addEventListener;
  const oldRaf = globalThis.requestAnimationFrame;
  const { host, input, parent, listeners } = editorFixture();
  let resize;
  globalThis.document = { activeElement: input, querySelector: () => null };
  globalThis.addEventListener = (type, fn) => { if (type === 'resize') resize = fn; };
  globalThis.requestAnimationFrame = (fn) => fn();
  try {
    keepEditorOpen(host);
    listeners.get('focusin')({ target: input });
    assert.equal(host.style.flex, 'none');
    assert.equal(host.style.width, '300px');

    // Klavye yalnızca yüksekliği değiştirir; genişlik aynı kaldığı için odak korunur.
    parent.clientWidth = 300;
    resize();
    assert.equal(host.style.flex, 'none');

    // Rotasyonda blur başarısız olsa bile eski genişlik/yükseklik kalmamalıdır.
    parent.clientWidth = 500;
    resize();
    assert.equal(input.blurCalls, 1);
    assert.equal(host.style.flex, '');
    assert.equal(host.style.width, '');
    assert.equal(host.style.height, '');
    assert.equal(host.style.transform, '');
  } finally {
    restoreGlobal('document', oldDocument);
    restoreGlobal('addEventListener', oldAddEventListener);
    restoreGlobal('requestAnimationFrame', oldRaf);
  }
});
