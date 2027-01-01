import { Window } from 'happy-dom';
import { createCanvas } from '@napi-rs/canvas';
import { AutoDraw, normalizeSketch } from './src/draw.js';

export async function makeRealVela() {
  const w = new Window({ url: 'https://borsam.test/' });
  w.document.write('<!doctype html><html><head></head><body><div id="chart" style="width:800px;height:500px"></div></body></html>');
  for (const k of Object.getOwnPropertyNames(w)) if (!(k in globalThis)) Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
  for (const k of ['window', 'document', 'navigator', 'localStorage', 'matchMedia', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    const v = k === 'window' ? w : k === 'document' ? w.document : k === 'navigator' ? w.navigator : k === 'localStorage' ? w.localStorage : k === 'matchMedia' ? w.matchMedia.bind(w) : k === 'getComputedStyle' ? w.getComputedStyle.bind(w) : k === 'requestAnimationFrame' ? (cb) => setTimeout(() => cb(performance.now()), 0) : clearTimeout;
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  Object.defineProperty(globalThis, 'Document', { value: w.HTMLDocument, configurable: true, writable: true });
  const dim = (el, a) => {
    const x = parseFloat(el.style?.[a]); if (Number.isFinite(x) && x > 0) return x;
    if (el.tagName === 'CANVAS') { const n = a === 'width' ? el.width : el.height; if (n > 0) return n; }
    return a === 'width' ? 800 : 500;
  };
  for (const [p, a] of [['clientWidth', 'width'], ['clientHeight', 'height'], ['offsetWidth', 'width'], ['offsetHeight', 'height']]) Object.defineProperty(w.HTMLElement.prototype, p, { configurable: true, get() { return dim(this, a); } });
  w.HTMLElement.prototype.getBoundingClientRect = function () { const width = dim(this, 'width'), height = dim(this, 'height'); return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON() { return this; } }; };
  class RO { constructor(cb) { this.cb = cb; } observe(t) { queueMicrotask(() => this.cb([{ target: t, devicePixelContentBoxSize: [{ inlineSize: dim(t, 'width'), blockSize: dim(t, 'height') }] }])); } unobserve() {} disconnect() {} }
  w.ResizeObserver = RO; globalThis.ResizeObserver = RO;
  w.HTMLCanvasElement.prototype.getContext = function (type) {
    if (type !== '2d') return null;
    if (!this.__native) {
      const initialWidth = this.width || 300, initialHeight = this.height || 150;
      this.__native = createCanvas(initialWidth, initialHeight);
      Object.defineProperty(this, 'width', { get() { return this.__native.width; }, set(v) { this.__native.width = v; } });
      Object.defineProperty(this, 'height', { get() { return this.__native.height; }, set(v) { this.__native.height = v; } });
    }
    if (this.__native.width !== this.width || this.__native.height !== this.height) { this.__native.width = this.width; this.__native.height = this.height; }
    const ctx = this.__native.getContext('2d');
    if (!ctx.__wrapped) {
      const draw = ctx.drawImage.bind(ctx); ctx.drawImage = (img, ...args) => draw(img?.__native ?? img, ...args);
      const fill = ctx.fillText.bind(ctx); ctx.fillText = (text, ...args) => { globalThis.__velaTextCalls ??= []; globalThis.__velaTextCalls.push({ text: String(text), args }); return fill(text, ...args); };
      ctx.__wrapped = true;
    }
    return ctx;
  };
  const { VelaWorkspace } = await import('@luxalgo/vela/workspace');
  const DAY = 86400000, T0 = Date.UTC(2025, 0, 1);
  const data = Array.from({ length: 120 }, (_, i) => { const c = 100 + i * .2 + Math.sin(i / 7) * 4; return { time: T0 + i * DAY, open: c - .5, high: c + 2, low: c - 2, close: c, volume: 1000 + i }; });
  const ws = new VelaWorkspace(w.document.querySelector('#chart'), { layout: false, data, timeframe: '1D', height: 500, live: false, animations: false, nativeBackend: 'canvas2d', drawings: { toolbar: false }, volume: false, persist: false, topbar: { left: [], right: [] } });
  await new Promise((r) => setTimeout(r, 800));
  return { w, ws, chart: ws.chart, bars: data, close: async () => { ws.destroy(); await w.happyDOM.close(); } };
}

const env = await makeRealVela();
try {
  const { chart, bars } = env;
  const draw = new AutoDraw(() => chart);
  console.log('projector', draw.projector()?.width, draw.projector()?.height, chart.getVisibleRange());
  const norm = normalizeSketch([
    { kind: 'line', points: [{ bar: 20, price: 100 }, { bar: 80, price: 110 }], label: 'Trend', labelPosition: 'start' },
    { kind: 'level', at: { bar: 60, price: 105 }, label: 'Direnç', labelPosition: 'end' },
    { kind: 'note', at: { bar: 60, price: 105 }, label: 'Önemli not' },
  ], [], bars);
  console.log('norm', norm.items.length, norm.skipped);
  const said = await draw.sketch(norm.items, norm.points, bars, async () => {}, { instant: true });
  console.log('said', said);
  console.log('report', JSON.stringify(draw.lastSketch, null, 2));
  console.log('objects', chart.drawings.all().map((d) => ({ id: d.id, type: d.type, text: d.text, anchors: d.anchors })));
  console.log('vector', draw.vectorObjects.map((o) => ({ kind: o.kind, geom: o.geometry, paintedOps: o.paintedOps, pixels: o.pixelEstimate })));
  draw.forceFramePaint();
  console.log('native text calls', (globalThis.__velaTextCalls ?? []).filter((x) => /Trend|Direnç|Önemli|YT/.test(x.text)).slice(-20));
  const ctx = draw._overlayCtx;
  if (ctx) { const img = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data; let n = 0; for (let i = 3; i < img.length; i += 4) if (img[i] > 10) n++; console.log('verify pixels', n, 'canvas', ctx.canvas.width, ctx.canvas.height); }
} finally { await env.close(); }
