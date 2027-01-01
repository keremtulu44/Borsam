// Borsam'ın dokunmatik çizim katmanı.
// Vela drawing model'ini ve boyamasını kullanır; pointer gesture'ları ise native
// Vela interaction'ından bağımsız olarak burada yönetir. Böylece AI tarafından
// oluşturulan nesneler de aynı seç/tasarla/büyüt stil akışından geçer.
import { createDrawing, deserializeDrawing, drawingTypes } from '@luxalgo/vela';

// Etiket/ikon tabloları ayrı ve Vela'sız modülde; stil paneli de aynı tabloyu
// kullanabilsin diye buradan yeniden dışa verilir (mevcut import yolları bozulmaz).
import {
  GROUP_ORDER, PLACEMENT_HINTS, TOOL_HINTS, groupLabel, toolIconPath, toolLabel,
} from './drawing-icons.js';

export {
  GROUP_ICON_PATHS, GROUP_ORDER, PLACEMENT_HINTS, TOOL_ANCHORS, TOOL_HINTS, TOOL_ICON_PATHS, TOUCH_GROUP_LABELS,
  TYPE_LABELS, groupLabel, toolIconPath, toolLabel,
} from './drawing-icons.js';

import {
  SNAP_PX, SNAP_PX_TOUCH, hitOrder, levelCandidates, nudgeDelta, selectionLabel,
  snapPoint, toleranceFromPixels, translatedAnchors,
} from './drawing-edit.js';

const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
const asFiniteNumber = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const asArray = (value) => Array.isArray(value) ? value : value == null ? [] : [value];

/** Mıknatıs etiketi için kısa fiyat biçimi. */
function formatPrice(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  const digits = Math.abs(number) >= 1000 ? 0 : Math.abs(number) >= 10 ? 2 : 4;
  return number.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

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
    const group = String(meta.group ?? 'other');
    return {
      type: String(meta.type),
      label: toolLabel(meta.type, meta.label),
      group,
      groupLabel: groupLabel(meta.group),
      placement,
      min,
      max,
      hint: TOOL_HINTS[String(meta.type)] ?? PLACEMENT_HINTS[placement] ?? PLACEMENT_HINTS.click,
      icon: toolIconPath(meta.type, group),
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

// ---------- Küçük ikonlar (dokunmatik HUD kendi kendine yeter) ----------
const HUD_ICONS = {
  style: 'M4 20h4L20 8l-4-4L4 16z',
  copy: 'M9 9h11v11H9zM4 15V4h11',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z',
  unlock: 'M7 11V8a5 5 0 0 1 9-3M5 11h14v9H5z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  eyeoff: 'M3 3l18 18M2 12s4-7 10-7c2 0 4 .6 5.4 1.4M12 19c-6 0-10-7-10-7s1.4-2.4 3.6-4.2',
  front: 'M12 3 4 7l8 4 8-4zM4 12l8 4 8-4M4 17l8 4 8-4',
  back: 'M4 7l8-4 8 4-8 4zM4 12l8 4 8-4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  magnet: 'M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4',
};

const HUD_ACTIONS = [
  { action: 'style', icon: 'style', label: 'Stili düzenle' },
  { action: 'copy', icon: 'copy', label: 'Kopyala' },
  { action: 'lock', icon: 'lock', label: 'Kilitle / kilidi aç' },
  { action: 'visibility', icon: 'eye', label: 'Gizle / göster' },
  { action: 'front', icon: 'front', label: 'Öne getir' },
  { action: 'back', icon: 'back', label: 'Arkaya gönder' },
  { action: 'delete', icon: 'trash', label: 'Sil' },
];

const DOUBLE_TAP_MS = 380;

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
    getBars = () => [],
    getPriceStep = () => null,
    snap = true,
    hud = true,
    onSelect = () => {},
    onSelectionChange = () => {},
    onOpenStyle = () => {},
    onToolChange = () => {},
    onCreated = () => {},
    onAction = () => {},
    onNotice = () => {},
    onRemoved = () => {},
    onUndo = () => {},
    onError = () => {},
    document: doc = globalThis.document,
    window: win = globalThis.window,
  } = {}) {
    if (!chart || !host) throw new Error('Dokunmatik çizim katmanı için chart ve host gerekir.');
    this.chart = chart;
    this.host = host;
    this.projectorFactory = projector;
    this.getBars = getBars;
    this.getPriceStep = getPriceStep;
    this.snapEnabled = Boolean(snap);
    this.hudEnabled = hud !== false;
    this.onSelect = onSelect;
    this.onSelectionChange = onSelectionChange;
    this.onOpenStyle = onOpenStyle;
    this.onToolChange = onToolChange;
    this.onCreated = onCreated;
    this.onAction = onAction;
    this.onNotice = onNotice;
    this.onRemoved = onRemoved;
    this.onUndo = onUndo;
    this.onError = onError;
    this.document = doc;
    this.window = win;
    this.enabled = true;
    this.activeTool = null;
    // Çoklu seçim: panel ve grafik aynı listeyi görür.
    this.selectedIds = [];
    this.draft = null;
    this.cursor = null;
    this.gesture = null;
    this.guide = null;
    this.overlay = null;
    this.overlayCtx = null;
    this.actionBar = null;
    this.hudEl = null;
    this.hudLabel = null;
    this.hudButtons = new Map();
    this.nudgeState = null;
    this.nudgeTimer = null;
    this.lastTap = null;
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

  /** @deprecated tekli API; yeni kod selectedIds kullanır. */
  get selectedId() {
    return this.selectedIds[0] ?? null;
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

  // ---------- Piyasa yardımcıları (mıknatıs + klavye adımı) ----------
  marketBars() {
    try {
      return (asArray(this.getBars?.() ?? [])).filter((bar) => Number.isFinite(Number(bar?.time)));
    } catch { return []; }
  }

  barSpan() {
    const list = this.marketBars();
    if (list.length < 2) return 60;
    const last = Number(list[list.length - 1].time);
    const previous = Number(list[list.length - 2].time);
    const span = Math.abs(last - previous);
    return Number.isFinite(span) && span > 0 ? span : 60;
  }

  priceStep() {
    const explicit = Number(this.getPriceStep?.());
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    const list = this.marketBars();
    const last = list[list.length - 1];
    const close = Number(last?.close ?? last?.price);
    if (Number.isFinite(close) && close > 0) return Math.max(0.0001, Number((close * 0.0005).toPrecision(2)));
    return 0.01;
  }

  toggleSnap(force = null) {
    this.snapEnabled = force == null ? !this.snapEnabled : Boolean(force);
    this.updateActionBar();
    this.onNotice('snap', this.snapEnabled ? 'Mıknatıs açık: çizim mum dibine/tepesine oturur.' : 'Mıknatıs kapalı: serbest konum.');
    return this.snapEnabled;
  }

  // ---------- Yaşam döngüsü ----------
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
      this.buildModeBar();
      this.buildHud();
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

  /** Yerleştirme modu çubuğu: Bitir / Vazgeç / Mıknatıs + ipucu. */
  buildModeBar() {
    const bar = this.document.createElement('div');
    bar.className = 'borsam-touch-actions';
    bar.hidden = true;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Çizim yerleştirme');
    const hint = this.document.createElement('span');
    hint.className = 'borsam-touch-hint';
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
    const magnet = this.document.createElement('button');
    magnet.type = 'button';
    magnet.className = 'borsam-touch-snap';
    magnet.onclick = () => { this.toggleSnap(); this.updateActionBar(); };
    bar.append(hint, magnet, finish, cancel);
    this.host.append(bar);
    this.actionBar = bar;
    this.actionHint = hint;
    this.snapButton = magnet;
  }

  /** Seçili nesne için yüzen işlem çubuğu (stil, kopya, kilit, sıra, sil). */
  buildHud() {
    if (!this.hudEnabled) return;
    const bar = this.document.createElement('div');
    bar.className = 'borsam-touch-hud';
    bar.hidden = true;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Seçili çizim işlemleri');
    const label = this.document.createElement('span');
    label.className = 'borsam-touch-hud-label';
    bar.append(label);
    for (const item of HUD_ACTIONS) {
      const button = this.document.createElement('button');
      button.type = 'button';
      button.className = 'borsam-touch-hud-btn';
      button.dataset.action = item.action;
      button.setAttribute('aria-label', item.label);
      button.title = item.label;
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${HUD_ICONS[item.icon]}"/></svg>`;
      button.onclick = (event) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        this.runAction(item.action);
      };
      this.hudButtons.set(item.action, button);
      bar.append(button);
    }
    this.host.append(bar);
    this.hudEl = bar;
    this.hudLabel = label;
    this.updateHud();
  }

  runAction(action) {
    if (!this.selectedIds.length) return;
    try {
      const result = this.onAction(action, [...this.selectedIds]);
      if (result && typeof result.then === 'function') result.catch((error) => this.onError(error));
    } catch (error) { this.onError(error); }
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
    if (!this.enabled && this.hudEl) this.hudEl.hidden = true;
    this.drawOverlay();
    return this;
  }

  destroy() {
    this.cancelAll({ disarm: true });
    this.flushNudge({ silent: true });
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
    this.hudEl?.remove?.();
    this.hudEl = null;
    this.hudButtons.clear();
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
    this.updateHud();
    this.drawOverlay();
  }

  scheduleDraw() {
    if (this._raf != null) return;
    if (typeof this.window?.requestAnimationFrame !== 'function') { this.drawOverlay(); return; }
    this._raf = this.window.requestAnimationFrame(() => { this._raf = null; this.drawOverlay(); });
  }

  // ---------- Çizim yardımcıları ----------
  liveDrawing(id) {
    const doc = (this.chart?.drawings?.all?.() ?? []).find((item) => String(item?.id) === String(id));
    if (!doc) return null;
    try { return deserializeDrawing(doc); } catch { return null; }
  }

  serializedDrawing(id) {
    return clone((this.chart?.drawings?.all?.() ?? []).find((item) => String(item?.id) === String(id)) ?? null);
  }

  selectedDocs() {
    const all = this.chart?.drawings?.all?.() ?? [];
    const byId = new Map(all.map((doc) => [String(doc?.id), doc]));
    return this.selectedIds.map((id) => byId.get(String(id))).filter(Boolean);
  }

  selectionBounds(docs = this.selectedDocs()) {
    const projector = this.getProjector();
    if (!projector) return null;
    let left = Infinity; let top = Infinity; let right = -Infinity; let bottom = -Infinity;
    for (const doc of docs) {
      try {
        const drawing = deserializeDrawing(doc);
        const bounds = drawing?.bounds?.(projector);
        if (!bounds || ![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite)) continue;
        left = Math.min(left, bounds.x); top = Math.min(top, bounds.y);
        right = Math.max(right, bounds.x + Math.max(0, bounds.w)); bottom = Math.max(bottom, bounds.y + Math.max(0, bounds.h));
      } catch { /* bozuk geometri konumlandırmayı engellemesin */ }
    }
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return { x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) };
  }

  // ---------- Overlay ----------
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
    const selectedDocs = this.selectedDocs().filter((doc) => doc.visible !== false);
    const primaryId = selectedDocs[0] ? String(selectedDocs[0].id) : null;
    for (const doc of selectedDocs) {
      let drawing = null;
      try { drawing = deserializeDrawing(doc); } catch { drawing = null; }
      if (!drawing) continue;
      const isPrimary = String(doc.id) === primaryId;
      const bounds = drawing.bounds?.(projector);
      if (bounds && Number.isFinite(bounds.x) && Number.isFinite(bounds.y)) {
        ctx.save();
        ctx.strokeStyle = doc.locked ? '#e0b45e' : isPrimary ? '#8fb0d4' : '#5f7fa6';
        ctx.lineWidth = 1.5;
        ctx.setLineDash?.(isPrimary ? [4, 3] : [2, 3]);
        ctx.strokeRect(bounds.x - 3, bounds.y - 3, Math.max(1, bounds.w) + 6, Math.max(1, bounds.h) + 6);
        ctx.restore();
      }
      if (!isPrimary || doc.locked) continue;
      const handles = drawing.handlePoints?.(projector) ?? [];
      ctx.save();
      ctx.fillStyle = '#0c0f13';
      ctx.strokeStyle = '#b9cfe6';
      ctx.lineWidth = 1.5;
      for (const [x, y] of handles) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      const scaleHandle = this.customScaleHandle(drawing, projector);
      if (scaleHandle) {
        ctx.fillStyle = '#8fb0d4';
        ctx.strokeStyle = '#e6eef7';
        ctx.fillRect(scaleHandle.x - 5, scaleHandle.y - 5, 10, 10);
        ctx.strokeRect(scaleHandle.x - 5, scaleHandle.y - 5, 10, 10);
      }
      ctx.restore();
    }
    // Mıknatıs kılavuzu: fiyat yatay, bar zamanı dikey.
    if (this.guide) {
      const width = this.overlay.width / dpr;
      const height = this.overlay.height / dpr;
      ctx.save();
      ctx.strokeStyle = 'rgba(143, 176, 212, 0.9)';
      ctx.lineWidth = 1;
      ctx.setLineDash?.([3, 4]);
      if (Number.isFinite(this.guide.x)) {
        ctx.beginPath(); ctx.moveTo(this.guide.x, 0); ctx.lineTo(this.guide.x, height); ctx.stroke();
      }
      if (Number.isFinite(this.guide.y)) {
        ctx.beginPath(); ctx.moveTo(0, this.guide.y); ctx.lineTo(width, this.guide.y); ctx.stroke();
        ctx.setLineDash?.([]);
        if (this.guide.label) {
          ctx.font = '600 11px system-ui, sans-serif';
          const text = this.guide.label;
          const padding = 5;
          const textWidth = ctx.measureText?.(text)?.width ?? text.length * 6;
          const boxX = Math.max(2, width - textWidth - padding * 2 - 6);
          const boxY = Math.max(2, Math.min(height - 18, this.guide.y - 9));
          ctx.fillStyle = 'rgba(12, 15, 19, 0.92)';
          ctx.fillRect(boxX, boxY, textWidth + padding * 2, 18);
          ctx.fillStyle = '#cfe0f0';
          ctx.fillText?.(text, boxX + padding, boxY + 13);
        }
      }
      ctx.restore();
    }
    if (this.draft) {
      ctx.save();
      ctx.fillStyle = '#cfe0f0';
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
    const all = this.chart?.drawings?.all?.() ?? [];
    const ids = new Set(all.map((doc) => String(doc?.id)));
    const kept = this.selectedIds.filter((id) => ids.has(String(id)));
    const changed = kept.length !== this.selectedIds.length;
    if (changed) {
      this.selectedIds = kept;
      try { this.chart.drawings.select?.(kept); } catch { /* seçim opsiyonel */ }
      if (!kept.length) this.guide = null;
      try { this.onSelectionChange([...kept]); } catch { /* callback hatası çizimi bozmaz */ }
    }
    this.updateActionBar();
    this.updateHud();
    this.scheduleDraw();
  }

  updateActionBar() {
    if (!this.actionBar) return;
    const visible = Boolean(this.activeTool && this.draft);
    this.actionBar.hidden = !visible;
    const finish = this.actionBar.querySelector('.borsam-touch-finish');
    if (finish) finish.disabled = !this.draft || this.draft.anchors.length < this.draft.anchorSchema().min;
    if (this.actionHint) {
      const tool = this.activeTool ? touchDrawingCatalog().find((item) => item.type === this.activeTool) : null;
      this.actionHint.textContent = tool ? touchToolHint(tool) : '';
    }
    if (this.snapButton) {
      this.snapButton.dataset.state = this.snapEnabled ? 'on' : 'off';
      this.snapButton.setAttribute('aria-pressed', this.snapEnabled ? 'true' : 'false');
      this.snapButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${HUD_ICONS.magnet}"/></svg><span>Mıknatıs</span>`;
      this.snapButton.title = this.snapEnabled ? 'Mıknatıs açık: mum seviyelerine oturur' : 'Mıknatıs kapalı: serbest konum';
    }
  }

  updateHud() {
    if (!this.hudEl) return;
    const docs = this.selectedDocs();
    const visible = Boolean(this.hudEnabled && this.enabled && docs.length && !this.activeTool);
    this.hudEl.hidden = !visible;
    if (!visible) return;
    const primary = docs[0];
    const locked = docs.some((doc) => doc.locked);
    const hidden = docs.every((doc) => doc.visible === false);
    this.hudLabel.textContent = selectionLabel(docs);
    const lockButton = this.hudButtons.get('lock');
    if (lockButton) {
      const label = locked ? 'Kilidi aç' : 'Kilitle';
      lockButton.setAttribute('aria-label', label);
      lockButton.title = label;
      lockButton.dataset.state = locked ? 'on' : 'off';
      lockButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${locked ? HUD_ICONS.unlock : HUD_ICONS.lock}"/></svg>`;
    }
    const eyeButton = this.hudButtons.get('visibility');
    if (eyeButton) {
      const label = hidden ? 'Göster' : 'Gizle';
      eyeButton.setAttribute('aria-label', label);
      eyeButton.title = label;
      eyeButton.dataset.state = hidden ? 'off' : 'on';
      eyeButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${hidden ? HUD_ICONS.eyeoff : HUD_ICONS.eye}"/></svg>`;
    }
    this.positionHud();
  }

  positionHud() {
    if (!this.hudEl || this.hudEl.hidden) return;
    const bounds = this.selectionBounds();
    const width = Math.max(1, this.host?.clientWidth || 1);
    const height = Math.max(1, this.host?.clientHeight || 1);
    const centerX = bounds ? bounds.x + bounds.w / 2 : width / 2;
    const x = Math.max(96, Math.min(width - 96, centerX));
    // Üstte yer yoksa çubuk nesnenin altına iner; tutamaçları örtmesin.
    const above = bounds ? bounds.y : height / 2;
    const below = bounds ? bounds.y + bounds.h : height / 2;
    const side = above < 64 && below < height - 24 ? 'below' : 'above';
    const anchorY = side === 'below' ? Math.min(height - 16, below) : Math.max(52, above);
    this.hudEl.dataset.side = side;
    this.hudEl.style.left = `${Math.round(x)}px`;
    this.hudEl.style.top = `${Math.round(anchorY)}px`;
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

  // ---------- İsabet ----------
  /**
   * Tutamaçlar yalnız seçili nesnede aranır; gövde isabeti ise zIndex sırasıyla
   * (en üstteki kazanır). Önceki sürüm `docs.reverse()` kullanıyordu, bu yüzden
   * "Öne getir" sonrası hâlâ alttaki nesne seçiliyordu.
   */
  hitTest(x, y, tolerance = 12) {
    const projector = this.getProjector();
    if (!projector) return null;
    const docs = this.chart?.drawings?.all?.() ?? [];
    const byId = new Map(docs.map((doc) => [String(doc?.id), doc]));
    const primaryId = this.selectedIds[0] ? String(this.selectedIds[0]) : null;
    if (primaryId) {
      const doc = byId.get(primaryId);
      if (doc && doc.visible !== false) {
        let drawing = null;
        try { drawing = deserializeDrawing(doc); } catch { drawing = null; }
        if (drawing) {
          const scaleHandle = this.customScaleHandle(drawing, projector);
          if (scaleHandle && Math.hypot(x - scaleHandle.x, y - scaleHandle.y) <= tolerance + 4) {
            return { id: primaryId, handle: CUSTOM_SCALE_HANDLE, drawing, doc };
          }
          try {
            const handle = drawing.hitHandle?.(x, y, projector, tolerance) ?? -1;
            if (!doc.locked && handle >= 0) return { id: primaryId, handle, drawing, doc };
          } catch { /* tutamaç geometrisi yoksa gövde isabetine düş */ }
        }
      }
    }
    for (const doc of hitOrder(docs)) {
      if (!doc || doc.visible === false) continue;
      let drawing = null;
      try { drawing = deserializeDrawing(doc); } catch { continue; }
      if (!drawing) continue;
      try {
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
    // Vela'nın kendi popup/toolbar/dialog'ları ve Borsam HUD'ları native input'a ait kalır.
    if (typeof event.target.closest === 'function' && event.target.closest('.vela-dpop, .vela-dialog, .vela-menu, .vela-popover, .vela-mobilebar, .borsam-touch-palette, .borsam-touch-hud, .borsam-touch-actions')) return false;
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

  // ---------- Pointer olayları ----------
  onPointerDown(event) {
    if (!this.enabled || (event.button != null && event.button !== 0)) return;
    if (!this.isPlotEvent(event)) return;
    const point = this.eventPoint(event);
    if (!point) return;
    this.flushNudge();
    const hit = this.activeTool ? null : this.hitTest(point.x, point.y, event.pointerType === 'touch' ? 18 : 10);
    if (!this.activeTool && !hit) {
      if (this.selectedIds.length) this.select([], { open: false });
      return; // boş grafikte native pan/zoom devam eder
    }
    this.consume(event);
    this.capturePointer(event);
    this.pointerDownAt(point.x, point.y, {
      pointerType: event.pointerType,
      pointerId: event.pointerId,
      additive: Boolean(event.shiftKey || event.ctrlKey || event.metaKey),
    });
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

  /** Çift dokunuş / çift tık = stili düzenle (tek dokunuş artık panel açmaz). */
  onDoubleClick(event) {
    if (!this.enabled || !this.isPlotEvent(event)) return;
    if (this.activeTool && this.draft && this.draft.anchorSchema().max > this.draft.anchorSchema().min) {
      this.consume(event);
      this.finishPlacement();
      return;
    }
    const point = this.eventPoint(event);
    if (!point) return;
    const hit = this.hitTest(point.x, point.y, 12);
    if (!hit) return;
    this.consume(event);
    this.openStyle(hit.id);
  }

  openStyle(id = this.selectedId) {
    if (id == null) return;
    try { this.onOpenStyle(String(id)); } catch (error) { this.onError(error); }
  }

  onKeyDown(event) {
    const target = event?.target;
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT' || target?.isContentEditable) return;
    // Panel/sohbet/alt menüdeki ok tuşları çizimi kaydırmasın: klavye kısayolları
    // yalnız grafik yüzeyi odağa sahipken geçerlidir.
    if (typeof target?.closest === 'function'
      && target.closest('dialog, #sheet, #chat, #dock, #bnav, #hub-top, #ask, .borsam-touch-hud, .borsam-touch-actions')) return;
    const hasSelection = this.selectedIds.length > 0;
    if (event.key === 'Escape' && (this.activeTool || this.gesture || this.draft)) {
      this.consume(event);
      this.cancelAll({ disarm: true });
      return;
    }
    if (event.key === 'Escape' && hasSelection) {
      this.consume(event);
      this.select([], { open: false });
      return;
    }
    if (event.key === 'Enter' && this.activeTool && this.draft) {
      this.consume(event);
      this.finishPlacement();
      return;
    }
    if (event.key === 'Enter' && hasSelection && !this.activeTool) {
      this.consume(event);
      this.openStyle();
      return;
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && hasSelection && !this.activeTool) {
      this.consume(event);
      this.deleteSelection();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'z' && !this.activeTool) {
      this.consume(event);
      this.undo();
      return;
    }
    if (!hasSelection || this.activeTool) return;
    const arrows = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    const direction = arrows[event.key];
    if (!direction) return;
    this.consume(event);
    // Ok tuşları: ince ayar. Gerçek yazma 420 ms sonra tek işlemde yapılır,
    // böylece her tuş basışı Vela history'sine ayrı adım eklemez.
    this.nudge(direction, { large: Boolean(event.shiftKey) });
  }

  // ---------- Seçim ----------
  select(value, { additive = false, open = false, silent = false } = {}) {
    const incoming = value == null ? [] : asArray(value).map((item) => String(item)).filter(Boolean);
    let next;
    if (additive && incoming.length) {
      const set = new Set(this.selectedIds);
      for (const id of incoming) { if (set.has(id)) set.delete(id); else set.add(id); }
      next = [...set];
    } else next = [...new Set(incoming)];
    const changed = next.length !== this.selectedIds.length || next.some((id, index) => id !== this.selectedIds[index]);
    this.selectedIds = next;
    try { this.chart.drawings.select?.(next); } catch { /* renderer seçimi opsiyonel */ }
    if (changed && !silent) {
      this.flushNudge();
      this.scheduleDraw();
      this.updateHud();
      try { this.onSelectionChange([...next]); } catch { /* callback hatası seçimi bozmaz */ }
    }
    if (open && next.length === 1) this.openStyle(next[0]);
    return next[0] ?? null;
  }

  selectAll() {
    const ids = (this.chart?.drawings?.all?.() ?? []).filter((doc) => doc.visible !== false).map((doc) => String(doc.id));
    return this.select(ids, { open: false });
  }

  deleteSelection() {
    const docs = this.selectedDocs();
    if (!docs.length) return [];
    if (docs.some((doc) => doc.locked)) {
      this.onNotice('locked', 'Kilitli çizim silinemez; önce kilidi açın.');
      return [];
    }
    const ids = docs.map((doc) => String(doc.id));
    const store = this.chart?.drawings;
    try {
      if (typeof store?.removeMany === 'function') store.removeMany(ids);
      else for (const id of ids) store?.remove?.(id);
    } catch (error) {
      this.onError(error);
      return [];
    }
    this.selectedIds = [];
    try { this.chart.drawings.select?.([]); } catch { /* opsiyonel */ }
    this.guide = null;
    this.scheduleDraw();
    this.updateHud();
    try { this.onSelectionChange([]); } catch { /* opsiyonel */ }
    try { this.onRemoved(ids); } catch (error) { this.onError(error); }
    return ids;
  }

  undo() {
    const store = this.chart?.drawings;
    if (typeof store?.undo !== 'function') return false;
    try {
      if (typeof store.canUndo === 'function' && store.canUndo() === false) return false;
      const result = store.undo();
      if (result === false || result?.ok === false) return false;
      this.refresh();
      try { this.onUndo(); } catch { /* opsiyonel */ }
      return true;
    } catch (error) {
      this.onError(error);
      return false;
    }
  }

  // ---------- Mıknatıs ----------
  snapAt(x, y, paneId = 'price') {
    const projector = this.getProjector();
    if (!projector) return { point: null, guide: null, snapped: false };
    const point = projector.pxToPoint(x, y, paneId);
    if (!point) return { point: null, guide: null, snapped: false };
    if (!this.snapEnabled) return { point, guide: null, snapped: false };
    const isPrice = String(paneId ?? 'price') === 'price';
    const px = this.gesture?.pointerType === 'touch' ? SNAP_PX_TOUCH : SNAP_PX;
    const below = projector.pxToPoint(x, y + 8, paneId);
    const right = projector.pxToPoint(x + 8, y, paneId);
    const pxPerPrice = isPrice && below && Number.isFinite(below.price) ? Math.abs(below.price - point.price) / 8 : 0;
    const pxPerTime = right && Number.isFinite(right.time) ? Math.abs(right.time - point.time) / 8 : 0;
    const tolerance = toleranceFromPixels({ px, pxPerPrice, pxPerTime });
    const bars = this.marketBars();
    const levels = isPrice ? levelCandidates(this.chart?.drawings?.all?.() ?? [], { exclude: this.selectedIds }) : [];
    const result = snapPoint(point, {
      bars, levels,
      toleranceTime: tolerance.toleranceTime,
      tolerancePrice: isPrice ? tolerance.tolerancePrice : 0,
    });
    const guide = result.guide && projector.xOf && projector.yOf
      ? {
        x: result.guide.time != null ? projector.xOf(result.point.time) : NaN,
        y: result.guide.price != null ? projector.yOf(result.point.price, paneId) : NaN,
        label: result.guide.price != null ? formatPrice(result.point.price) : null,
      }
      : null;
    return { point: result.point, guide, snapped: Boolean(result.timeSnapped || result.priceSnapped) };
  }

  haptic(ms = 8) {
    try { this.window?.navigator?.vibrate?.(ms); } catch { /* titreşim yok */ }
  }

  // ---------- Sürükleme / büyütme ----------
  pointerDownAt(x, y, meta = {}) {
    if (!this.enabled) return false;
    if (this.activeTool) {
      this.gesture = { kind: 'placing', pointerId: meta.pointerId ?? null, startX: x, startY: y };
      this.addDraftPoint(x, y);
      return true;
    }
    const hit = this.hitTest(x, y, meta.pointerType === 'touch' ? 18 : 10);
    if (!hit) { this.select([], { open: false }); return false; }
    // Kilitli nesne seçilebilir ama geometrisi değiştirilemez. Sessiz kalmak
    // yerine tek seferlik açıklama gösterilir.
    if (hit.doc?.locked) {
      this.select([hit.id], { open: false, additive: Boolean(meta.additive) });
      this.onNotice('locked', 'Çizim kilitli: taşımak için kilidi açın.');
      this.haptic(12);
      return false;
    }
    const alreadySelected = this.selectedIds.map(String).includes(String(hit.id));
    if (meta.additive) this.select([hit.id], { open: false, additive: true });
    else if (!alreadySelected) this.select([hit.id], { open: false });
    const selection = this.selectedIds.length ? this.selectedIds : [hit.id];
    const originals = selection.map((id) => {
      const doc = this.serializedDrawing(id);
      return doc ? { id: String(id), doc } : null;
    }).filter(Boolean);
    if (!originals.length) return false;
    const primary = originals.find((entry) => String(entry.id) === String(hit.id)) ?? originals[0];
    const startPoint = this.getProjector()?.pxToPoint(x, y, primary.doc.paneId ?? 'price') ?? null;
    this.gesture = {
      kind: hit.handle >= 0 || hit.handle === CUSTOM_SCALE_HANDLE ? 'resize' : 'drag',
      id: String(hit.id),
      handle: hit.handle,
      startX: x,
      startY: y,
      startPoint,
      startData: startPoint,
      originals,
      primaryId: primary.id,
      moved: false,
      snapped: false,
      pointerType: meta.pointerType,
      pointerId: meta.pointerId ?? null,
    };
    return true;
  }

  pointerMoveAt(x, y, meta = {}) {
    if (!this.gesture) {
      if (this.activeTool && this.draft) {
        this.cursor = this.getProjector()?.pxToPoint(x, y, this.draft.paneId) ?? this.cursor;
        this.updateGhost();
      }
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
    const primaryOriginal = gesture.originals.find((entry) => entry.id === gesture.primaryId) ?? gesture.originals[0];
    const paneId = primaryOriginal?.doc?.paneId ?? 'price';
    const snap = this.snapAt(x, y, paneId);
    const current = snap.point ?? projector.pxToPoint(x, y, paneId);
    if (!current) return;
    if (snap.snapped && !gesture.snapped) { gesture.snapped = true; this.haptic(6); }
    if (!snap.snapped) gesture.snapped = false;
    this.guide = snap.guide;
    const start = gesture.startPoint ?? projector.pxToPoint(gesture.startX, gesture.startY, paneId);
    const dt = current.time - start.time;
    const dp = current.price - start.price;
    const working = [];
    for (const entry of gesture.originals) {
      const isPrimary = entry.id === gesture.primaryId;
      const instance = deserializeDrawing(entry.doc);
      if (!instance) continue;
      if (isPrimary && gesture.kind === 'resize' && gesture.handle === CUSTOM_SCALE_HANDLE) {
        const bounds = instance.bounds?.(projector);
        if (bounds && [bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite)) {
          instance.anchors = scaleBrushAnchors(
            entry.doc.anchors ?? [], projector, bounds,
            { x: gesture.startX, y: gesture.startY }, { x, y }, entry.doc.paneId ?? 'price',
          );
        }
      } else if (isPrimary && gesture.kind === 'resize') {
        instance.dragHandle?.(gesture.handle, current);
        instance.constrainHandleDrag?.(gesture.handle);
      } else if (isPrimary) {
        const moved = instance.translateBody?.(dt, dp, clone(entry.doc.anchors ?? []));
        instance.anchors = Array.isArray(moved) ? moved : translatedAnchors(entry.doc.anchors, dt, dp);
      } else {
        // Çoklu seçimde diğer nesneler aynı delta ile birlikte taşınır.
        instance.anchors = translatedAnchors(entry.doc.anchors, dt, dp);
      }
      working.push({ id: entry.id, doc: instance.serialize() });
    }
    gesture.working = working;
    try { this.chart.drawings.setExternalDrag?.(working.map((entry) => entry.doc)); } catch { /* preview kritik değil */ }
    this.scheduleDraw();
    this.positionHud();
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
    this.guide = null;
    if (!gesture.moved) {
      this.clearExternalDrag();
      const now = Date.now();
      const isDouble = this.lastTap && this.lastTap.id === gesture.primaryId && now - this.lastTap.at < DOUBLE_TAP_MS;
      this.lastTap = { id: gesture.primaryId, at: now };
      this.select(gesture.originals.map((entry) => entry.id), { open: false });
      if (isDouble) { this.lastTap = null; this.openStyle(gesture.primaryId); }
      this.scheduleDraw();
      return;
    }
    this.commitGesture(gesture);
  }

  /** Sürükleme sonucunu tek işlemde yazar; doğrulama başarısızsa geri alır. */
  commitGesture(gesture) {
    const working = gesture.working ?? [];
    if (!working.length) { this.clearExternalDrag(); return; }
    const patches = working.map((entry) => ({
      id: entry.id,
      patch: {
        anchors: clone(entry.doc?.anchors ?? []),
        ...(entry.doc?.props !== undefined ? { props: clone(entry.doc.props) } : {}),
      },
    }));
    try {
      this.applyPatches(patches);
    } catch (error) {
      this.clearExternalDrag();
      this.onError(error);
      return;
    }
    this.clearExternalDrag();
    // Doğrulama: yazılan anchor'lar gerçekten store'da mı? Sessiz kayıp olmasın.
    const all = this.chart?.drawings?.all?.() ?? [];
    const byId = new Map(all.map((doc) => [String(doc?.id), doc]));
    for (const patch of patches) {
      const stored = byId.get(patch.id);
      const storedAnchors = stored?.anchors ?? [];
      const sameLength = storedAnchors.length === patch.patch.anchors.length;
      const finite = storedAnchors.every((anchor) => Number.isFinite(Number(anchor?.time)) && Number.isFinite(Number(anchor?.price)));
      if (!stored || !sameLength || !finite) {
        const revert = gesture.originals.map((entry) => ({ id: entry.id, patch: { anchors: clone(entry.doc?.anchors ?? []) } }));
        try { this.applyPatches(revert); } catch { /* geri alma da başarısızsa hata bildirilir */ }
        this.onError(new Error('Geometri kaydı doğrulanamadı; değişiklik geri alındı.'));
        this.scheduleDraw();
        return;
      }
    }
    this.select(gesture.originals.map((entry) => entry.id), { open: false, silent: true });
    try { this.onCreated(gesture.primaryId, null, { edited: true }); } catch { /* opsiyonel */ }
    this.haptic(10);
    this.scheduleDraw();
    this.updateHud();
  }

  applyPatches(patches = []) {
    const store = this.chart?.drawings;
    const list = asArray(patches).filter((entry) => entry && entry.id);
    if (!store || !list.length) throw new Error('Güncellenecek çizim yok.');
    if (list.length > 1) {
      if (typeof store.updateMany !== 'function') throw new Error('Toplu güncelleme bu renderer’da desteklenmiyor.');
      store.updateMany(list);
      return;
    }
    if (typeof store.update !== 'function') throw new Error('Çizim güncelleme API’sı yok.');
    store.update(list[0].id, list[0].patch);
  }

  // ---------- Klavye ince ayarı ----------
  nudge(direction, { large = false } = {}) {
    const docs = this.selectedDocs().filter((doc) => !doc.locked);
    if (!docs.length) return false;
    const axis = direction === 'up' || direction === 'down' ? 'price' : 'time';
    const step = nudgeDelta(direction, {
      axis, barSpan: this.barSpan(), tickSize: this.priceStep(), large,
    });
    if (!this.nudgeState) {
      this.nudgeState = {
        time: 0, price: 0,
        docs: docs.map((doc) => ({ id: String(doc.id), anchors: clone(doc.anchors ?? []) })),
      };
    }
    this.nudgeState.time += step.time;
    this.nudgeState.price += step.price;
    const preview = this.nudgeState.docs.map((entry) => ({
      ...(this.serializedDrawing(entry.id) ?? {}),
      anchors: translatedAnchors(entry.anchors, { time: this.nudgeState.time, price: this.nudgeState.price }),
    }));
    try { this.chart.drawings.setExternalDrag?.(preview); } catch { /* preview opsiyonel */ }
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(() => this.flushNudge(), 420);
    this.scheduleDraw();
    this.positionHud();
    return true;
  }

  flushNudge({ silent = false } = {}) {
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = null;
    const state = this.nudgeState;
    this.nudgeState = null;
    if (!state) return;
    if (!state.time && !state.price) { this.clearExternalDrag(); return; }
    const patches = state.docs
      .filter((entry) => this.serializedDrawing(entry.id))
      .map((entry) => ({
        id: entry.id,
        patch: { anchors: translatedAnchors(entry.anchors, { time: state.time, price: state.price }) },
      }));
    if (!patches.length) { this.clearExternalDrag(); return; }
    try {
      this.applyPatches(patches);
      if (!silent) this.haptic(6);
    } catch (error) {
      if (!silent) this.onError(error);
    } finally {
      this.clearExternalDrag();
      this.scheduleDraw();
      this.updateHud();
    }
  }

  // ---------- Yerleştirme ----------
  arm(type) {
    const tool = touchDrawingCatalog().find((item) => item.type === type);
    if (!tool) throw new Error('Bu çizim aracı Vela kayıtlarında bulunamadı.');
    this.cancelAll({ disarm: true });
    this.flushNudge({ silent: true });
    this.enabled = true;
    this.setNativeInteraction(false);
    this.activeTool = type;
    this.selectedIds = [];
    this.chart.drawings.select?.([]);
    this.chart.drawings.setTool?.(null);
    this.onSelectionChange([]);
    this.onToolChange(type);
    this.updateActionBar();
    this.updateHud();
    this.scheduleDraw();
    return tool;
  }

  disarm() {
    this.cancelAll({ disarm: true });
    this.onToolChange(null);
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
    this.select([id], { open: false });
    this.onToolChange(null);
    this.onCreated(id, doc.type);
    this.haptic(14);
    this.scheduleDraw();
    return id;
  }

  cancelAll({ disarm = false } = {}) {
    this.gesture = null;
    this.draft = null;
    this.cursor = null;
    this.guide = null;
    this.clearExternalGhost();
    this.clearExternalDrag();
    this.updateActionBar();
    if (disarm) {
      this.activeTool = null;
      this.onToolChange(null);
    }
    this.updateHud();
    this.scheduleDraw();
  }
}
