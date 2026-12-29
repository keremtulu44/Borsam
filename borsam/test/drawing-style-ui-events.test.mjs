import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mountDrawingStyleUI } from '../src/drawing-style-ui.js';

class FakeNode {
  constructor(tagName = 'div') {
    this.tagName = String(tagName).toUpperCase();
    this.childNodes = [];
    this.attributes = {};
    this.dataset = {};
    this.listeners = new Map();
    this.parentNode = null;
    this.textContent = '';
    this.value = '';
    this.checked = false;
    this.hidden = false;
    this.disabled = false;
  }
  get children() { return this.childNodes.filter((node) => node.nodeType !== 3); }
  append(...nodes) {
    for (const node of nodes) {
      const child = node != null && typeof node === 'object' ? node : { nodeType: 3, textContent: String(node ?? '') };
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, callback) {
    const list = this.listeners.get(type) ?? [];
    list.push(callback);
    this.listeners.set(type, list);
  }
  removeEventListener(type, callback) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item !== callback));
  }
  dispatchEvent(event) {
    event.target ??= this;
    event.currentTarget = this;
    event.defaultPrevented ??= false;
    event.preventDefault ??= function () { this.defaultPrevented = true; };
    for (const callback of this.listeners.get(event.type) ?? []) callback.call(this, event);
    const handler = this[`on${event.type}`];
    if (typeof handler === 'function') handler.call(this, event);
    if (event.bubbles && this.parentNode) this.parentNode.dispatchEvent(event);
    return !event.defaultPrevented;
  }
  focus() { globalThis.document.activeElement = this; }
}

class FakeDocument extends FakeNode {
  constructor() { super('#document'); this.activeElement = null; }
  createElement(tag) { return new FakeNode(tag); }
}

function event(type, props = {}) { return { type, bubbles: false, ...props }; }
function all(root, predicate, output = []) {
  for (const node of root.children) {
    if (predicate(node)) output.push(node);
    all(node, predicate, output);
  }
  return output;
}
const byLabel = (root, label) => all(root, (node) => node.attributes['aria-label'] === label)[0];
const button = (root, label) => all(root, (node) => node.tagName === 'BUTTON' && node.textContent === label)[0];

function controllerFixture() {
  const drawing = { id: 'd1', type: 'box', style: { lineColor: '#111111' }, text: { value: 'X' }, visible: true, locked: false, zIndex: 1 };
  return {
    selectedIds: ['d1'], selectedId: 'd1', draft: structuredClone(drawing), dirty: true,
    errors: [], unsupported: [], warnings: [], capabilities: {},
    rows: () => [], templates: () => [], getTheme: () => 'dark',
    patchCalls: 0, cancelCalls: 0, destroyCalls: 0, showCalls: 0,
    patch(patch) {
      this.patchCalls += 1;
      this.draft = { ...this.draft, ...patch, style: { ...this.draft.style, ...(patch.style ?? {}) }, text: { ...this.draft.text, ...(patch.text ?? {}) } };
      return { errors: [], unsupported: [], warnings: [] };
    },
    showPreview() { this.showCalls += 1; return Promise.resolve({ supported: true }); },
    cancel() { this.cancelCalls += 1; this.dirty = false; },
    apply() { return Promise.resolve({ status: 'applied' }); },
    destroy() { this.destroyCalls += 1; },
  };
}

function mount(t, controller = controllerFixture()) {
  const old = { document: globalThis.document, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  const document = new FakeDocument();
  const callbacks = new Map();
  let nextId = 1;
  globalThis.document = document;
  globalThis.requestAnimationFrame = (callback) => { const id = nextId++; callbacks.set(id, callback); return id; };
  globalThis.cancelAnimationFrame = (id) => callbacks.delete(id);
  t.after(() => {
    for (const [key, value] of Object.entries({ document: old.document, requestAnimationFrame: old.raf, cancelAnimationFrame: old.caf })) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  });
  const container = new FakeNode('div');
  const handle = mountDrawingStyleUI(container, controller, { onClose: () => { controller.closed = true; } });
  const flush = () => {
    const pending = [...callbacks.values()];
    callbacks.clear();
    for (const callback of pending) callback();
  };
  return { container, controller, document, callbacks, flush, handle };
}

test('Vazgeç cancels a scheduled preview before its RAF runs', (t) => {
  const f = mount(t);
  const color = byLabel(f.container, 'Çizgi rengi');
  color.value = '#22c55e';
  color.oninput();
  assert.equal(f.callbacks.size, 1);
  button(f.container, 'Vazgeç').onclick();
  assert.equal(f.callbacks.size, 0);
  f.flush();
  assert.equal(f.controller.showCalls, 0);
  assert.equal(f.controller.cancelCalls, 1);
});

test('document Escape cancels dirty draft and destroy removes the document listener', (t) => {
  const f = mount(t);
  const color = byLabel(f.container, 'Çizgi rengi');
  color.oninput();
  assert.equal(f.callbacks.size, 1);
  const escape = event('keydown', { key: 'Escape' });
  f.document.dispatchEvent(escape);
  assert.equal(escape.defaultPrevented, true);
  assert.equal(f.callbacks.size, 0);
  assert.equal(f.controller.cancelCalls, 1);
  f.handle.destroy();
  f.document.dispatchEvent(event('keydown', { key: 'Escape' }));
  assert.equal(f.controller.cancelCalls, 1);
  assert.equal(f.controller.destroyCalls, 1);
});

test('tab list uses ARIA relationships and arrow-key roving focus', (t) => {
  const f = mount(t);
  const tabs = all(f.container, (node) => node.attributes.role === 'tab');
  const styleTab = tabs.find((node) => node.dataset.tab === 'style');
  const treeTab = tabs.find((node) => node.dataset.tab === 'tree');
  assert.equal(styleTab.attributes['aria-controls'], 'drawing-style-panel-style');
  styleTab.dispatchEvent(event('keydown', { key: 'ArrowRight' }));
  assert.equal(treeTab.attributes['aria-selected'], 'true');
  assert.equal(f.document.activeElement, treeTab);
  assert.equal(styleTab.tabIndex, -1);
  assert.equal(treeTab.tabIndex, 0);
});

test('Kapat dirty draft’i sessizce atmaz: önce uyarır, Vazgeç sonrası kapanır', (t) => {
  const f = mount(t);
  byLabel(f.container, 'Çizgi rengi').oninput();
  button(f.container, 'Kapat').onclick();
  // Eski davranış draft'ı sessizce iptal ediyordu; yeni davranış korur ve uyarır.
  assert.equal(f.controller.cancelCalls, 0);
  assert.equal(f.controller.closed, undefined);
  assert.equal(f.callbacks.size, 0);
  const status = all(f.container, (node) => node.attributes.role === 'status')[0];
  assert.match(status.textContent, /Kaydedilmemiş değişiklik/);
  button(f.container, 'Vazgeç').onclick();
  assert.equal(f.controller.cancelCalls, 1);
  button(f.container, 'Kapat').onclick();
  assert.equal(f.controller.closed, true);
});

test('a preview promise resolving after Vazgeç cannot overwrite the cancelled state', async (t) => {
  const f = mount(t);
  let resolvePreview;
  f.controller.showPreview = () => {
    f.controller.showCalls += 1;
    return new Promise((resolve) => { resolvePreview = resolve; });
  };
  byLabel(f.container, 'Çizgi rengi').oninput();
  f.flush();
  assert.equal(f.controller.showCalls, 1);
  button(f.container, 'Vazgeç').onclick();
  resolvePreview({ supported: true });
  await Promise.resolve();
  await Promise.resolve();
  const status = all(f.container, (node) => node.attributes.role === 'status')[0];
  assert.match(status.textContent, /geri alındı/);
  assert.doesNotMatch(status.textContent, /ghost önizlemesinde/);
});
