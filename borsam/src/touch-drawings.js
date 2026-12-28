// Borsam'ın dokunmatik çizim katmanı.
// Vela drawing model'ini ve boyamasını kullanır; pointer gesture'ları ise native
// Vela interaction'ından bağımsız olarak burada yönetir. Böylece AI tarafından
// oluşturulan nesneler de aynı seç/tasarla/büyüt stil akışından geçer.
import { createDrawing, deserializeDrawing, drawingTypes } from '@luxalgo/vela';

export const TOUCH_GROUP_LABELS = {
  lines: 'Çizgiler',
  shapes: 'Şekiller',
  annotations: 'Notlar',
  channels: 'Kanallar',
  pitchforks: 'Pitchfork',
  stamps: 'İşaretler',
  fibonacci: 'Fibonacci & Gann',
  geometry: 'Geometri',
  patterns: 'Formasyonlar',
  measure: 'Ölçüm & Pozisyon',
  priceaction: 'Fiyat hareketi',
  other: 'Diğer',
};

const GROUP_ORDER = [
  'lines', 'shapes', 'channels', 'pitchforks', 'fibonacci', 'geometry',
  'patterns', 'annotations', 'stamps', 'priceaction', 'measure', 'other',
];

// Vela'nın İngilizce varsayılan etiketlerini, sık kullanılan araçlarda Türkçe
// tutarız. Bilinmeyen yeni araçlar için metadata etiketini korumak isteriz.
const TYPE_LABELS = {
  trendline: 'Trend çizgisi', hline: 'Yatay çizgi', ray: 'Işın', extendedline: 'Uzayan çizgi',
  vline: 'Dikey çizgi', hray: 'Yatay ışın', crossline: 'Çapraz çizgi', infoline: 'Bilgi çizgisi',
  trendangle: 'Trend açısı', box: 'Dikdörtgen', text: 'Metin', callout: 'Balon not',
  note: 'Not', pricenote: 'Fiyat notu', comment: 'Yorum', pricelabel: 'Fiyat etiketi',
  signpost: 'Yön işareti', parallelchannel: 'Paralel kanal', disjointchannel: 'Ayrık kanal',
  flattopbottom: 'Yatay üst/alt', regressionchannel: 'Regresyon kanalı', pitchfork: 'Pitchfork',
  schiffpitchfork: 'Schiff pitchfork', modifiedschiffpitchfork: 'Değiştirilmiş Schiff',
  insidepitchfork: 'Inside pitchfork', arrow: 'Ok', ellipse: 'Elips', triangle: 'Üçgen',
  polyline: 'Çoklu çizgi', freehand: 'Serbest fırça', highlighter: 'Vurgulayıcı', circle: 'Daire',
  rotatedrect: 'Dönük dikdörtgen', path: 'Serbest yol', arc: 'Yay', curve: 'Eğri',
  arrowmarkup: 'Yukarı ok işareti', arrowmarkdown: 'Aşağı ok işareti', flagmark: 'Bayrak',
  iconstamp: 'İkon işareti', fibretracement: 'Fibonacci geri çekilme', fibextension: 'Fibonacci uzantı',
  fibextensiontrend: 'Trende göre Fib uzantı', fibfan: 'Fib fan', fibtimezones: 'Fib zaman bölgeleri',
  fibchannel: 'Fib kanalı', fibspeedfan: 'Fib hız direnci fanı', trendfibtime: 'Trende göre Fib zaman',
  fibcircles: 'Fib daireleri', fibarcs: 'Fib hız yayı', fibwedge: 'Fib kama', fibspiral: 'Fib spiral',
  gannfan: 'Gann fanı', gannbox: 'Gann kutusu', gannsquare: 'Gann karesi', dedekind: 'Dedekind',
  sonic: 'Sonic', supersonic: 'Supersonic', goldensonic: 'Altın Sonic', goldensupersonic: 'Altın Supersonic',
  xabcd: 'XABCD formasyonu', abcd: 'ABCD formasyonu', elliottimpulse: 'Elliott itki',
  elliottcorrection: 'Elliott düzeltme', headshoulders: 'Baş ve omuzlar', gartley: 'Gartley',
  bat: 'Yarasa', butterfly: 'Kelebek', crab: 'Yengeç', shark: 'Köpekbalığı', cypher: 'Cypher',
  datepricerange: 'Tarih ve fiyat aralığı', position: 'Uzun/kısa pozisyon', magnifier: 'Büyütme',
  anchoredvwap: 'Çapraz VWAP', fixedrangevp: 'Sabit aralık hacim profili',
  fairvaluegap: 'Adil değer boşluğu', orderblock: 'Order block', liquidity: 'Likidite',
};

const PLACEMENT_HINTS = {
  click: 'Grafiğe dokunarak noktaları yerleştir',
  drag: 'Grafiğe basıp sürükleyerek bırak',
  freehand: 'Parmağını grafikte sürükleyerek çiz',
};

const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
const asFiniteNumber = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

// Vela'nın BrushStroke türleri (freehand/highlighter) handlePoints() boş
// döndürür. Borsam katmanı bu iki tür için ayrı bir ölçekleme tutamacı sunar;
// diğer türlerde native handle/index sözleşmesi değiştirilmez.
const CUSTOM_SCALE_HANDLE = -2;
const CUSTOM_SCALE_GAP = 10;

/** Vela kayıtlarındaki bütün araçları, dokunmatik yerleşim kurallarıyla birlikte verir. */
export function touchDrawingCatalog() {
  return drawingTypes().map((meta) => {
    let drawing = null;
    try { drawing = createDrawing(meta.type, { paneId: 'price' }); } catch { /* bilinmeyen araç */ }
    const schema = drawing?.anchorSchema?.() ?? { min: 1, max: 1 };
    const placement = drawing?.placementMode?.() ?? 'click';
    const min = Math.max(1, asFiniteNumber(schema.min, 1));
    const max = Math.max(min, asFiniteNumber(schema.max, min));
    return {
      type: String(meta.type),
      label: TYPE_LABELS[meta.type] ?? (typeof meta.label === 'string' ? meta.label : meta.type),
      group: String(meta.group ?? 'other'),
      groupLabel: TOUCH_GROUP_LABELS[meta.group] ?? TOUCH_GROUP_LABELS.other,
      placement,
      min,
      max,
      hint: PLACEMENT_HINTS[placement] ?? PLACEMENT_HINTS.click,
    };
  }).sort((a, b) => {
    const ga = GROUP_ORDER.indexOf(a.group) < 0 ? GROUP_ORDER.length : GROUP_ORDER.indexOf(a.group);
    const gb = GROUP_ORDER.indexOf(b.group) < 0 ? GROUP_ORDER.length : GROUP_ORDER.indexOf(b.group);
    return ga - gb || a.label.localeCompare(b.label, 'tr');
  });
}

export function touchToolHint(tool) {
  if (!tool) return '';
  if (tool.max > tool.min && tool.placement === 'click') return `${tool.hint}; bitirmek için Bitir`;
  return tool.hint;
}

/** Pixel delta yerine data-space translate kullanan araçlar için güvenli fallback. */
export function translateAnchors(anchors, dt, dp) {
  return (anchors ?? []).map((point) => ({
    time: asFiniteNumber(point?.time) + asFiniteNumber(dt),
    price: asFiniteNumber(point?.price) + asFiniteNumber(dp),
  }));
}

/** Fırça anchor'larını ekran merkezine göre uniform olmayan X/Y ölçe. */
export function scaleBrushAnchors(anchors, projector, bounds, from, to, paneId = 'price') {
  const center = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
  const startX = from.x - center.x;
  const startY = from.y - center.y;
  const endX = to.x - center.x;
  const endY = to.y - center.y;
  const sx = Math.abs(startX) > 0.001 ? endX / startX : 1;
  const sy = Math.abs(startY) > 0.001 ? endY / startY : 1;
  return (anchors ?? []).map((point) => {
    const px = projector.xOf?.(point.time);
    const py = projector.yOf?.(point.price, paneId);
    if (!Number.isFinite(px) || !Number.isFinite(py)) return clone(point);
    const next = projector.pxToPoint?.(center.x + (px - center.x) * sx, center.y + (py - center.y) * sy, paneId);
    return next ?? clone(point);
  });
}

/**
 * Native renderer'ın projector'ını ve drawing model'ini kullanan custom pointer
 * controller. Public chart.drawings API'si kalıcı store/history yazımında tek
 * kapıdır; native interaction ise docs interactive=false ile devre dışıdır.
 */
export class BorsamTouchDrawings {
  constructor({
    chart,
    host,
    projector = null,
    onSelect = () => {},
    onToolChange = () => {},
    onCreated = () => {},
    onError = () => {},
    document: doc = globalThis.document,
    window: win = globalThis.window,
  } = {}) {
    if (!chart || !host) throw new Error('Dokunmatik çizim katmanı için chart ve host gerekir.');
    this.chart = chart;
    this.host = host;
    this.projectorFactory = projector;
    this.onSelect = onSelect;
    this.onToolChange = onToolChange;
    this.onCreated = onCreated;
    this.onError = onError;
    this.document = doc;
    this.window = win;
    this.enabled = true;
    this.activeTool = null;
    this.selectedId = null;
    this.draft = null;
    this.cursor = null;
    this.gesture = null;
    this.overlay = null;
    this.overlayCtx = null;
    this.actionBar = null;
    this.resizeObserver = null;
    this.attached = false;
    this.previousInteractive = null;
    this._listeners = [];
    this._raf = null;
  }

  get renderer() {
    return this.chart?.renderer?.renderer ?? this.chart?.renderer ?? null;
  }

  get canvas() {
    return this.renderer?.dataCanvas ?? this.host?.querySelector?.('canvas') ?? null;
  }

  getProjector() {
    try {
      if (typeof this.projectorFactory === 'function') return this.projectorFactory(this.chart) ?? null;
      const renderer = this.renderer;
      if (typeof renderer?.drawingProjector === 'function') return renderer.drawingProjector() ?? null;
      // RendererControl'un public arayüzünde projector yoksa fail-closed yapar;
      // yanlış koordinatla kalıcı geometri yazılmaz.
      return null;
    } catch (error) {
      this.onError(error);
      return null;
    }
  }

  attach() {
    if (this.attached) return this;
    this.attached = true;
    const renderer = this.renderer;
    if (renderer && typeof renderer.readFeature === 'function') {
      this.previousInteractive = renderer.readFeature('drawingsInteractive');
    } else if (this.chart?.renderer && typeof this.chart.renderer.get === 'function') {
      this.previousInteractive = this.chart.renderer.get('drawingsInteractive');
    }
    this.setNativeInteraction(false);
    if (this.document?.createElement && this.host?.append) {
      this.overlay = this.document.createElement('canvas');
      this.overlay.className = 'borsam-touch-overlay';
      this.overlay.setAttribute('aria-hidden', 'true');
      this.overlayCtx = this.overlay.getContext?.('2d') ?? null;
      this.host.append(this.overlay);
      this.actionBar = this.document.createElement('div');
      this.actionBar.className = 'borsam-touch-actions';
      this.actionBar.hidden = true;
      const finish = this.document.createElement('button');
      finish.type = 'button';
      finish.textContent = 'Bitir';
      finish.className = 'borsam-touch-finish';
      finish.onclick = () => { this.finishPlacement(); this.updateActionBar(); };
      const cancel = this.document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = 'Vazgeç';
      cancel.className = 'borsam-touch-cancel';
      cancel.onclick = () => this.cancelAll({ disarm: true });
      this.actionBar.append(finish, cancel);
      this.host.append(this.actionBar);
      this.resizeOverlay();
      if (typeof this.window?.ResizeObserver === 'function') {
        this.resizeObserver = new this.window.ResizeObserver(() => this.resizeOverlay());
        this.resizeObserver.observe(this.host);
      } else {
        this.listen(this.window, 'resize', () => this.resizeOverlay());
      }
    }
    this.listen(this.host, 'pointerdown', (event) => this.onPointerDown(event), true);
    this.listen(this.host, 'pointermove', (event) => this.onPointerMove(event), true);
    this.listen(this.host, 'pointerup', (event) => this.onPointerUp(event), true);
    this.listen(this.host, 'pointercancel', (event) => this.onPointerCancel(event), true);
    this.listen(this.host, 'dblclick', (event) => this.onDoubleClick(event), true);
    this.listen(this.host?.ownerDocument ?? this.document, 'keydown', (event) => this.onKeyDown(event), true);
    this.drawOverlay();
    return this;
  }

  listen(target, type, callback, capture = false) {
    if (!target?.addEventListener) return;
    target.addEventListener(type, callback, capture);
    this._listeners.push({ target, type, callback, capture });
  }

  setNativeInteraction(value) {
    try {
      if (this.chart?.renderer && typeof this.chart.renderer.set === 'function') this.chart.renderer.set('drawingsInteractive', value);
      else if (this.renderer && typeof this.renderer.applyFeature === 'function') this.renderer.applyFeature('drawingsInteractive', value);
    } catch { /* renderer feature yoksa custom katman yine de model üzerinde çalışır */ }
  }

  setEnabled(value) {
    this.enabled = Boolean(value);
    if (!this.enabled) this.cancelAll({ disarm: true });
    this.setNativeInteraction(!this.enabled ? true : false);
    if (this.overlay) this.overlay.style.display = this.enabled ? '' : 'none';
    this.drawOverlay();
    return this;
  }

  destroy() {
    this.cancelAll({ disarm: true });
    for (const { target, type, callback, capture } of this._listeners.splice(0)) {
      target?.removeEventListener?.(type, callback, capture);
    }
    this.resizeObserver?.disconnect?.();
    this.resizeObserver = null;
    if (this._raf != null && typeof this.window?.cancelAnimationFrame === 'function') this.window.cancelAnimationFrame(this._raf);
    this._raf = null;
    this.clearExternalGhost();
    this.clearExternalDrag();
    this.overlay?.remove?.();
    this.overlay = null;
    this.overlayCtx = null;
    this.actionBar?.remove?.();
    this.actionBar = null;
    this.setNativeInteraction(this.previousInteractive !== false);
    this.attached = false;
  }

  resizeOverlay() {
    if (!this.overlay || !this.host) return;
    const width = Math.max(1, this.host.clientWidth || 1);
    const height = Math.max(1, this.host.clientHeight || 1);
    const dpr = Math.min(2, asFiniteNumber(this.window?.devicePixelRatio, 1));
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (this.overlay.width !== pixelWidth || this.overlay.height !== pixelHeight) {
      this.overlay.width = pixelWidth;
      this.overlay.height = pixelHeight;
      this.overlayCtx = this.overlay.getContext?.('2d') ?? null;
    }
    this.overlay.style.width = `${width}px`;
    this.overlay.style.height = `${height}px`;
    this.drawOverlay();
  }

  scheduleDraw() {
    if (this._raf != null) return;
    if (typeof this.window?.requestAnimationFrame !== 'function') { this.drawOverlay(); return; }
    this._raf = this.window.requestAnimationFrame(() => { this._raf = null; this.drawOverlay(); });
  }

  drawOverlay() {
    const ctx = this.overlayCtx;
    if (!ctx || !this.overlay) return;
    const dpr = Math.min(2, asFiniteNumber(this.window?.devicePixelRatio, 1));
    ctx.setTransform?.(1, 0, 0, 1, 0, 0);
    ctx.clearRect?.(0, 0, this.overlay.width, this.overlay.height);
    ctx.setTransform?.(dpr, 0, 0, dpr, 0, 0);
    if (!this.enabled) return;
    const projector = this.getProjector();
    if (!projector) return;
    const selected = this.selectedId ? this.liveDrawing(this.selectedId) : null;
    if (selected && selected.visible !== false) {
      const bounds = selected.bounds?.(projector);
      if (bounds && Number.isFinite(bounds.x) && Number.isFinite(bounds.y)) {
        ctx.save();
        ctx.strokeStyle = '#818cf8';
        ctx.lineWidth = 1.5;
        ctx.setLineDash?.([4, 3]);
        ctx.strokeRect(bounds.x - 3, bounds.y - 3, Math.max(1, bounds.w) + 6, Math.max(1, bounds.h) + 6);
        ctx.restore();
      }
      const handles = selected.handlePoints?.(projector) ?? [];
      ctx.save();
      ctx.fillStyle = '#0f131a';
      ctx.strokeStyle = '#a5b4fc';
      ctx.lineWidth = 1.5;
      for (const [x, y] of handles) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      const scaleHandle = this.customScaleHandle(selected, projector);
      if (scaleHandle) {
        ctx.fillStyle = '#818cf8';
        ctx.strokeStyle = '#e0e7ff';
        ctx.fillRect(scaleHandle.x - 5, scaleHandle.y - 5, 10, 10);
        ctx.strokeRect(scaleHandle.x - 5, scaleHandle.y - 5, 10, 10);
      }
      ctx.restore();
    }
    if (this.draft) {
      ctx.save();
      ctx.fillStyle = '#a5b4fc';
      for (const anchor of this.draft.anchors ?? []) {
        const x = projector.xOf?.(anchor.time);
        const y = projector.yOf?.(anchor.price, this.draft.paneId);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  refresh() {
    if (this.selectedId && !this.liveDrawing(this.selectedId)) this.selectedId = null;
    this.updateActionBar();
    this.scheduleDraw();
  }

  updateActionBar() {
    if (!this.actionBar) return;
    this.actionBar.hidden = !(this.activeTool && this.draft);
    const finish = this.actionBar.querySelector('.borsam-touch-finish');
    if (finish) finish.disabled = !this.draft || this.draft.anchors.length < this.draft.anchorSchema().min;
  }

  liveDrawing(id) {
    const doc = (this.chart?.drawings?.all?.() ?? []).find((item) => String(item?.id) === String(id));
    if (!doc) return null;
    try { return deserializeDrawing(doc); } catch { return null; }
  }

  serializedDrawing(id) {
    return clone((this.chart?.drawings?.all?.() ?? []).find((item) => String(item?.id) === String(id)) ?? null);
  }

  /** Native handle olmayan fırçalar için ekran-uzayı ölçekleme tutamacı. */
  customScaleHandle(drawing, projector = this.getProjector()) {
    if (!drawing || !projector || drawing.placementMode?.() !== 'freehand') return null;
    try {
      const nativeHandles = drawing.handlePoints?.(projector) ?? [];
      if (nativeHandles.length) return null;
      const bounds = drawing.bounds?.(projector);
      if (!bounds || ![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite)) return null;
      const width = this.host?.clientWidth;
      const height = this.host?.clientHeight;
      const x = bounds.x + bounds.w + CUSTOM_SCALE_GAP;
      const y = bounds.y + bounds.h + CUSTOM_SCALE_GAP;
      return {
        x: Number.isFinite(width) && width > 0 ? Math.max(6, Math.min(width - 6, x)) : x,
        y: Number.isFinite(height) && height > 0 ? Math.max(6, Math.min(height - 6, y)) : y,
      };
    } catch {
      return null;
    }
  }

  hitTest(x, y, tolerance = 12) {
    const projector = this.getProjector();
    if (!projector) return null;
    const docs = this.chart?.drawings?.all?.() ?? [];
    const selected = this.selectedId ? docs.find((doc) => String(doc.id) === String(this.selectedId)) : null;
    const ordered = selected ? [selected, ...docs.filter((doc) => doc !== selected).reverse()] : [...docs].reverse();
    for (const doc of ordered) {
      if (!doc || doc.visible === false) continue;
      let drawing;
      try { drawing = deserializeDrawing(doc); } catch { continue; }
      if (!drawing) continue;
      try {
        if (String(doc.id) === String(this.selectedId)) {
          const scaleHandle = this.customScaleHandle(drawing, projector);
          if (scaleHandle && Math.hypot(x - scaleHandle.x, y - scaleHandle.y) <= tolerance + 4) {
            return { id: String(doc.id), handle: CUSTOM_SCALE_HANDLE, drawing, doc };
          }
        }
        const handle = drawing.hitHandle?.(x, y, projector, tolerance) ?? -1;
        if (handle >= 0) return { id: String(doc.id), handle, drawing, doc };
        if (drawing.hitTest?.(x, y, projector, tolerance)) return { id: String(doc.id), handle: -1, drawing, doc };
      } catch { /* bozuk/eksik geometriyi başka bir nesneye geç */ }
    }
    return null;
  }

  eventPoint(event) {
    const canvas = this.canvas;
    if (!canvas?.getBoundingClientRect) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  isPlotEvent(event) {
    const canvas = this.canvas;
    if (!canvas || !event?.target) return false;
    if (event.target === canvas) return true;
    // Vela'nın kendi popup/toolbar/dialog'ları native input'a ait kalır.
    if (typeof event.target.closest === 'function' && event.target.closest('.vela-dpop, .vela-dialog, .vela-menu, .vela-popover, .vela-mobilebar, .borsam-touch-palette')) return false;
    return canvas.contains?.(event.target) === true;
  }

  capturePointer(event) {
    try { event?.target?.setPointerCapture?.(event.pointerId); } catch { /* pointer capture opsiyonel */ }
  }

  releasePointer(event) {
    try { event?.target?.releasePointerCapture?.(event.pointerId); } catch { /* pointer capture opsiyonel */ }
  }

  consume(event) {
    event?.preventDefault?.();
    event?.stopImmediatePropagation?.();
    event?.stopPropagation?.();
  }

  onPointerDown(event) {
    if (!this.enabled || (event.button != null && event.button !== 0)) return;
    if (!this.isPlotEvent(event)) return;
    const point = this.eventPoint(event);
    if (!point) return;
    const hit = this.activeTool ? null : this.hitTest(point.x, point.y, event.pointerType === 'touch' ? 18 : 10);
    if (!this.activeTool && !hit) {
      if (this.selectedId) this.select(null, { open: false });
      return; // boş grafikte native pan/zoom devam eder
    }
    this.consume(event);
    this.capturePointer(event);
    this.pointerDownAt(point.x, point.y, { pointerType: event.pointerType, pointerId: event.pointerId });
  }

  onPointerMove(event) {
    if (!this.enabled || !this.isPlotEvent(event)) return;
    if (!this.gesture && !this.activeTool) return;
    const point = this.eventPoint(event);
    if (!point) return;
    this.consume(event);
    this.pointerMoveAt(point.x, point.y, { pointerType: event.pointerType });
  }

  onPointerUp(event) {
    if (!this.enabled || !this.isPlotEvent(event)) return;
    if (!this.gesture && !this.activeTool) return;
    const point = this.eventPoint(event);
    if (!point) return;
    this.consume(event);
    this.pointerUpAt(point.x, point.y, { pointerType: event.pointerType, pointerId: event.pointerId });
    this.releasePointer(event);
  }

  onPointerCancel(event) {
    if (!this.gesture && !this.draft) return;
    this.consume(event);
    this.cancelAll({ disarm: true });
    this.releasePointer(event);
  }

  onDoubleClick(event) {
    if (!this.enabled || !this.isPlotEvent(event)) return;
    if (this.activeTool && this.draft && this.draft.anchorSchema().max > this.draft.anchorSchema().min) {
      this.consume(event);
      this.finishPlacement();
    }
  }

  onKeyDown(event) {
    const target = event?.target;
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) return;
    if (event.key === 'Escape' && (this.activeTool || this.gesture || this.draft)) {
      this.consume(event);
      this.cancelAll({ disarm: true });
    } else if (event.key === 'Enter' && this.activeTool && this.draft) {
      this.consume(event);
      this.finishPlacement();
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && this.selectedId && !this.activeTool) {
      const drawing = this.liveDrawing(this.selectedId);
      if (drawing?.locked) return;
      this.consume(event);
      this.chart.drawings.remove(this.selectedId);
      this.select(null, { open: false });
    }
  }

  arm(type) {
    const tool = touchDrawingCatalog().find((item) => item.type === type);
    if (!tool) throw new Error('Bu çizim aracı Vela kayıtlarında bulunamadı.');
    this.cancelAll({ disarm: true });
    this.enabled = true;
    this.setNativeInteraction(false);
    this.activeTool = type;
    this.selectedId = null;
    this.chart.drawings.select?.([]);
    this.chart.drawings.setTool?.(null);
    this.onToolChange(type);
    this.scheduleDraw();
    return tool;
  }

  disarm() {
    this.cancelAll({ disarm: true });
    this.onToolChange(null);
  }

  select(id, { open = true } = {}) {
    this.selectedId = id == null ? null : String(id);
    this.chart.drawings.select?.(this.selectedId ? [this.selectedId] : []);
    this.scheduleDraw();
    if (open && this.selectedId) this.onSelect(this.selectedId);
    return this.selectedId;
  }

  styleFor(type) {
    try {
      const defaults = this.chart.drawings.toolDefaults?.()?.[type];
      if (defaults?.style) return clone(defaults.style);
    } catch { /* varsayılan stil yok */ }
    return undefined;
  }

  startDraft(x, y) {
    const projector = this.getProjector();
    if (!projector) throw new Error('Grafik geometrisi hazır değil; önce grafiği aç.');
    const type = this.activeTool;
    const draft = createDrawing(type, { paneId: 'price', anchors: [], style: this.styleFor(type) });
    if (!draft) throw new Error('Çizim modeli oluşturulamadı.');
    const point = projector.pxToPoint(x, y, draft.paneId);
    const placed = draft.placeAnchor?.(0, point, projector, false) ?? point;
    draft.anchors = [placed];
    this.draft = draft;
    this.cursor = point;
    this.updateActionBar();
    const mode = draft.placementMode?.() ?? 'click';
    if (mode === 'click' && (draft.anchors.length >= draft.anchorSchema().min || draft.placementFinished?.())) {
      this.finishPlacement();
    } else {
      this.updateGhost();
    }
  }

  addDraftPoint(x, y) {
    if (!this.draft) { this.startDraft(x, y); return; }
    const projector = this.getProjector();
    if (!projector) throw new Error('Grafik geometrisi hazır değil.');
    const point = projector.pxToPoint(x, y, this.draft.paneId);
    const index = this.draft.anchors.length;
    const placed = this.draft.placeAnchor?.(index, point, projector, false) ?? point;
    this.draft.anchors.push(placed);
    this.cursor = point;
    this.updateActionBar();
    const schema = this.draft.anchorSchema();
    if (this.draft.anchors.length >= schema.max || this.draft.placementFinished?.()) this.finishPlacement();
    else this.updateGhost();
  }

  updateGhost() {
    if (!this.draft || typeof this.chart.drawings.setExternalGhost !== 'function') return;
    const projector = this.getProjector();
    if (!projector) return;
    const mode = this.draft.placementMode?.() ?? 'click';
    let ghost = this.draft;
    if (mode === 'click' && this.cursor) {
      const next = this.draft.placeAnchor?.(this.draft.anchors.length, this.cursor, projector, true) ?? this.cursor;
      const doc = this.draft.serialize();
      ghost = deserializeDrawing({ ...doc, anchors: [...doc.anchors, next] }) ?? this.draft;
    }
    try { this.chart.drawings.setExternalGhost(ghost.serialize()); } catch { /* preview kritik değil */ }
    this.scheduleDraw();
  }

  clearExternalGhost() {
    try { this.chart?.drawings?.setExternalGhost?.(null); } catch { /* yoksay */ }
  }

  clearExternalDrag() {
    try { this.chart?.drawings?.setExternalDrag?.(null); } catch { /* yoksay */ }
  }

  finishPlacement() {
    if (!this.draft) return null;
    const projector = this.getProjector();
    const draft = this.draft;
    const schema = draft.anchorSchema();
    if (!projector || draft.anchors.length < schema.min) return null;
    try { draft.onPlaced?.(projector); } catch (error) { this.onError(error); return null; }
    const doc = draft.serialize();
    const init = {
      paneId: doc.paneId ?? 'price',
      anchors: clone(doc.anchors ?? []),
      style: clone(doc.style ?? {}),
    };
    if (doc.text !== undefined) init.text = clone(doc.text);
    if (doc.props !== undefined) init.props = clone(doc.props);
    let created;
    try { created = this.chart.drawings.add(doc.type, init); } catch (error) { this.onError(error); return null; }
    if (!created) { this.onError(new Error('Çizim Vela store’a eklenemedi.')); return null; }
    const id = String(created.id);
    this.draft = null;
    this.cursor = null;
    this.activeTool = null;
    this.gesture = null;
    this.clearExternalGhost();
    this.updateActionBar();
    this.select(id, { open: false });
    this.onToolChange(null);
    this.onCreated(id, doc.type);
    this.scheduleDraw();
    return id;
  }

  pointerDownAt(x, y, meta = {}) {
    if (!this.enabled) return false;
    if (this.activeTool) {
      this.gesture = { kind: 'placing', pointerId: meta.pointerId ?? null, startX: x, startY: y };
      this.addDraftPoint(x, y);
      return true;
    }
    const hit = this.hitTest(x, y, meta.pointerType === 'touch' ? 18 : 10);
    if (!hit) { this.select(null, { open: false }); return false; }
    const original = this.serializedDrawing(hit.id);
    const working = deserializeDrawing(original);
    if (!working) return false;
    // Kilitli nesne seçilebilir ama geometrisi değiştirilemez; stil paneli
    // kilidi açmak için ayrı bir kullanıcı eylemi gerektirir.
    if (working.locked) {
      this.select(hit.id, { open: true });
      return false;
    }
    this.select(hit.id, { open: false });
    this.gesture = {
      kind: hit.handle >= 0 || hit.handle === CUSTOM_SCALE_HANDLE ? 'resize' : 'drag',
      id: hit.id,
      handle: hit.handle,
      startX: x,
      startY: y,
      startData: this.getProjector()?.pxToPoint(x, y, original.paneId ?? 'price'),
      original,
      working,
      moved: false,
      pointerType: meta.pointerType,
    };
    return true;
  }

  pointerMoveAt(x, y, meta = {}) {
    if (!this.gesture) {
      if (this.activeTool && this.draft) { this.cursor = this.getProjector()?.pxToPoint(x, y, this.draft.paneId) ?? this.cursor; this.updateGhost(); }
      return;
    }
    const gesture = this.gesture;
    if (gesture.kind === 'placing') {
      const projector = this.getProjector();
      if (!projector || !this.draft) return;
      this.cursor = projector.pxToPoint(x, y, this.draft.paneId);
      const mode = this.draft.placementMode?.() ?? 'click';
      if (mode === 'freehand' && gesture.pointerId != null) {
        const last = this.draft.anchors.at(-1);
        const lx = last ? projector.xOf(last.time) : NaN;
        const ly = last ? projector.yOf(last.price, this.draft.paneId) : NaN;
        if (!Number.isFinite(lx) || !Number.isFinite(ly) || Math.hypot(x - lx, y - ly) >= 4) {
          if (this.draft.anchors.length >= this.draft.anchorSchema().max) {
            const lastIndex = this.draft.anchors.length - 1;
            this.draft.anchors = this.draft.anchors.filter((_, index) => index % 2 === 0 || index === lastIndex);
          }
          this.draft.anchors.push(this.cursor);
        }
        this.updateGhost();
      } else this.updateGhost();
      return;
    }
    const slop = gesture.pointerType === 'touch' ? 8 : 3;
    if (!gesture.moved && Math.abs(x - gesture.startX) <= slop && Math.abs(y - gesture.startY) <= slop) return;
    gesture.moved = true;
    const projector = this.getProjector();
    if (!projector) return;
    const current = projector.pxToPoint(x, y, gesture.original.paneId ?? 'price');
    const working = deserializeDrawing(gesture.original);
    if (!working) return;
    if (gesture.kind === 'resize' && gesture.handle === CUSTOM_SCALE_HANDLE) {
      const bounds = working.bounds?.(projector);
      if (bounds && [bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite)) {
        working.anchors = scaleBrushAnchors(
          gesture.original.anchors ?? [], projector, bounds,
          { x: gesture.startX, y: gesture.startY }, { x, y }, gesture.original.paneId ?? 'price',
        );
      }
    } else if (gesture.kind === 'resize') {
      working.dragHandle?.(gesture.handle, current);
      working.constrainHandleDrag?.(gesture.handle);
    } else {
      const start = gesture.startData ?? projector.pxToPoint(gesture.startX, gesture.startY, working.paneId);
      const dt = current.time - start.time;
      const dp = current.price - start.price;
      const moved = working.translateBody?.(dt, dp, clone(gesture.original.anchors ?? []));
      working.anchors = Array.isArray(moved) ? moved : translateAnchors(gesture.original.anchors, dt, dp);
    }
    gesture.working = working;
    try { this.chart.drawings.setExternalDrag?.([working.serialize()]); } catch { /* preview kritik değil */ }
    this.scheduleDraw();
  }

  pointerUpAt(x, y, meta = {}) {
    const gesture = this.gesture;
    if (!gesture) return;
    if (gesture.kind === 'placing') {
      const mode = this.draft?.placementMode?.() ?? 'click';
      if (mode === 'drag') {
        this.addDraftPoint(x, y);
        if (this.draft && this.draft.anchors.length < this.draft.anchorSchema().min) this.cancelAll({ disarm: true });
        else if (this.draft) this.finishPlacement();
      } else if (mode === 'freehand') {
        if (this.draft && this.draft.anchors.length >= this.draft.anchorSchema().min) this.finishPlacement();
        else this.cancelAll({ disarm: true });
      }
      this.gesture = null;
      return;
    }
    this.gesture = null;
    if (!gesture.moved) {
      this.clearExternalDrag();
      this.select(gesture.id, { open: true });
      return;
    }
    const working = gesture.working ?? deserializeDrawing(gesture.original);
    if (!working) { this.clearExternalDrag(); return; }
    const doc = working.serialize();
    const patch = { anchors: clone(doc.anchors ?? []) };
    const originalProps = gesture.original.props;
    if (doc.props !== undefined || originalProps !== undefined) patch.props = clone(doc.props ?? {});
    try {
      // Geometry deliberate olarak VelaDrawingAdapter.applyPatches whitelist'ini
      // gevşetmeden, public partial-update API'sinden geçer.
      this.chart.drawings.update(gesture.id, patch);
      this.clearExternalDrag();
      this.select(gesture.id, { open: false });
      this.onCreated(gesture.id, doc.type, { edited: true });
    } catch (error) {
      this.clearExternalDrag();
      this.onError(error);
    }
  }

  cancelAll({ disarm = false } = {}) {
    this.gesture = null;
    this.draft = null;
    this.cursor = null;
    this.clearExternalGhost();
    this.clearExternalDrag();
    this.updateActionBar();
    if (disarm) {
      this.activeTool = null;
      this.onToolChange(null);
    }
    this.scheduleDraw();
  }
}
