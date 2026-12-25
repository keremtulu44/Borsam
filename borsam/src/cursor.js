// Gerçek Vela koordinat sistemiyle çalışan piksel-hassas canlı çizim imleci.
// Şekillerin üstünde sürükleme (sol-üst → sağ-alt kutu, P1 → P2 trend) yapar.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const easeOutCubic = (t) => 1 - (1 - t) ** 3;

/**
 * Vela'nın kendi `drawingProjector()` nesnesini kullanarak (zaman, fiyat) noktasını
 * `#chart` konteynerine göre gerçek CSS piksel koordinatına çevirir.
 */
export function makeProjector(chart, hostEl, bars = []) {
  const hostRect = hostEl?.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 390, height: 420 };
  try {
    const rr = chart?.renderer?.renderer;
    const proj = rr?.drawingProjector?.();
    const cv = rr?.dataCanvas;
    if (proj && typeof proj.xOf === 'function' && typeof proj.yOf === 'function' && cv) {
      const cr = cv.getBoundingClientRect();
      const dx = cr.left - hostRect.left;
      const dy = cr.top - hostRect.top;
      const pane = proj.paneRect?.('price') ?? { top: 0, height: proj.height || cr.height };
      const maxX = Math.max(20, proj.width || cr.width);
      const maxY = Math.max(20, (pane.top ?? 0) + (pane.height || cr.height));
      return {
        exact: true,
        width: hostRect.width,
        height: hostRect.height,
        toPx(time, price) {
          const x = proj.xOf(time);
          const y = proj.yOf(price, 'price');
          if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
          return {
            x: dx + Math.min(maxX - 4, Math.max(4, x)),
            y: dy + Math.min(maxY - 4, Math.max((pane.top ?? 0) + 4, y)),
            rawX: dx + x,
            rawY: dy + y,
          };
        },
      };
    }
  } catch { /* yedek hesaba düş */ }

  // Yedek (sadece projector erişilemediğinde)
  let vr = {};
  try { vr = chart?.getVisibleRange?.() || {}; } catch { /* yok */ }
  const from = vr.from ?? bars[0]?.time ?? 0;
  const to = vr.to ?? bars.at(-1)?.time ?? 1;
  const win = bars.filter((b) => b.time >= from && b.time <= to);
  const src = win.length > 5 ? win : bars;
  let min = Infinity, max = -Infinity;
  for (const b of src) { if (b.low < min) min = b.low; if (b.high > max) max = b.high; }
  if (!Number.isFinite(min) || max <= min) { min = 0; max = 100; }
  const W = Math.max(100, hostRect.width - 64);
  const H = Math.max(100, hostRect.height - 28);
  return {
    exact: false,
    width: hostRect.width,
    height: hostRect.height,
    toPx(time, price) {
      const x = ((time - from) / ((to - from) || 1)) * W;
      const y = (1 - (price - min) / (max - min)) * H;
      return {
        x: Math.min(W - 4, Math.max(4, x)),
        y: Math.min(H - 4, Math.max(4, y)),
        rawX: x, rawY: y,
      };
    },
  };
}

/** Gerçek piksel koordinatlarında süzülen, iz ve etiket rozeti çizen canlı imleç. */
export class DrawCursor {
  constructor(getChart, hostEl, { calm = false } = {}) {
    this.getChart = getChart;
    this.hostEl = hostEl;
    this.calm = calm;
    this.dot = null;
    this.tag = null;
    this.trailSvg = null;
    this.trail = null;
    this.lastPx = null;
    this._rafId = 0;
    this._epoch = 0;
  }

  ensure(width, height) {
    if (!this.hostEl) return;
    if (!this.trailSvg) {
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.id = 'draw-trail';
      const pl = document.createElementNS(NS, 'polyline');
      pl.setAttribute('fill', 'none');
      pl.setAttribute('stroke', '#818cf8');
      pl.setAttribute('stroke-width', '1.8');
      pl.setAttribute('stroke-dasharray', '4 3');
      pl.setAttribute('opacity', '.8');
      svg.append(pl);
      this.hostEl.append(svg);
      this.trailSvg = svg;
      this.trail = pl;
      this.points = [];
    }
    this.trailSvg.setAttribute('viewBox', `0 0 ${Math.max(1, width)} ${Math.max(1, height)}`);
    if (!this.dot) {
      const d = document.createElement('div');
      d.id = 'draw-cursor';
      d.setAttribute('aria-hidden', 'true');
      d.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 3l16 7.5-7 2-3.5 7z" fill="#818cf8" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      const t = document.createElement('span');
      t.className = 'dc-tag';
      t.hidden = true;
      d.append(t);
      this.hostEl.append(d);
      this.dot = d;
      this.tag = t;
    }
  }

  place(x, y, label = '', { dragging = false, tone = '' } = {}) {
    if (!this.dot) return;
    this.dot.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    this.dot.classList.toggle('dragging', dragging);
    this.dot.dataset.tone = tone;
    if (label) {
      this.tag.textContent = label;
      this.tag.hidden = false;
      // Sağ kenara yaklaşılırsa etiketi sola al
      this.tag.classList.toggle('left', x > (this.hostEl?.clientWidth || 360) - 150);
    } else {
      this.tag.hidden = true;
    }
    this.lastPx = { x, y };
  }

  resetTrail() {
    this.points = [];
    this.trail?.setAttribute('points', '');
  }

  pushTrail(x, y) {
    if (!this.trail) return;
    this.points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    if (this.points.length > 40) this.points.shift();
    this.trail.setAttribute('points', this.points.join(' '));
  }

  /** İmleci p noktasından hedefe (time, price) akıcı biçimde süz. */
  async moveTo(target, bars, { label = '', duration = 260, signal = null, tone = '', dragging = false, onFrame = null } = {}) {
    if (signal?.aborted) return false;
    const proj = makeProjector(this.getChart(), this.hostEl, bars);
    const end = proj.toPx(target.time, target.price);
    if (!end) return false;
    if (this.calm || duration <= 0) {
      if (onFrame) onFrame(1);
      return true;
    }
    this.ensure(proj.width, proj.height);
    const start = this.lastPx ?? { x: end.x - 18, y: end.y - 12 };
    const t0 = performance.now();
    const epoch = this._epoch;
    await new Promise((resolve) => {
      const step = (now) => {
        if (signal?.aborted || this._epoch !== epoch) { this._rafId = 0; return resolve(); }
        const raw = Math.min(1, (now - t0) / duration);
        const k = easeOutCubic(raw);
        const x = start.x + (end.x - start.x) * k;
        const y = start.y + (end.y - start.y) * k;
        this.place(x, y, label, { dragging, tone });
        if (dragging) this.pushTrail(x, y);
        if (onFrame) onFrame(k);
        if (raw < 1) this._rafId = requestAnimationFrame(step);
        else { this._rafId = 0; resolve(); }
      };
      this._rafId = requestAnimationFrame(step);
    });
    return !signal?.aborted && this._epoch === epoch;
  }

  /** Tespit aşamasında bulunan noktaların üzerinden hızlıca geçerek "önce tespit" hissi verir. */
  async scan(targets, bars, { label = 'Tespit ediliyor…', signal = null, perMs = 110 } = {}) {
    if (this.calm || !targets?.length) return;
    this.resetTrail();
    for (const pt of targets.slice(0, 8)) {
      if (signal?.aborted) return;
      await this.moveTo(pt, bars, { label, duration: perMs, signal, tone: 'scan' });
    }
    if (!signal?.aborted) await sleep(80);
  }

  /**
   * İmleci başlangıç köşesine/noktasına getirip hedefe sürüklerken gerçek Vela çizimini canlı büyütür.
   * `onProgress(k)`: 0 → 1 arasında ilerleme.
   */
  async dragShape(fromPt, toPt, bars, { label = '', duration = 360, signal = null, tone = '', onProgress = null } = {}) {
    if (signal?.aborted) return false;
    this.resetTrail();
    const ok = await this.moveTo(fromPt, bars, { label, duration: this.calm ? 0 : 180, signal, tone });
    if (!ok || signal?.aborted) return false;
    if (this.calm) {
      onProgress?.(1);
      return true;
    }
    return this.moveTo(toPt, bars, { label, duration, signal, tone, dragging: true, onFrame: onProgress });
  }

  clear() {
    this._epoch++;
    if (this._rafId) {
      try { cancelAnimationFrame(this._rafId); } catch { /* yoksay */ }
      this._rafId = 0;
    }
    this.dot?.remove();
    this.trailSvg?.remove();
    this.dot = this.tag = this.trailSvg = this.trail = this.lastPx = null;
    this.points = [];
  }
}
