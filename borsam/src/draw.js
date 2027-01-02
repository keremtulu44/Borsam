// Analiz sonuçlarını Vela'nın çizim araçları + ekran koordinatlı (bar→x, price→y) vektörel tuval katmanıyla çizer.
// P0: diyagonal geometriler (line, arrow, channel, fib, scenario, path, note) her zaman mum üstü (zIndex: 10000)
// piksel-hassas vektörel katmanda çizilir ve aynı karede nesne/piksel doğrulaması yapılır (verified:true|false).
import * as A from './analysis.js';
import { animateAnchors, createMotionPolicy } from './drawing-motion.js';

/** MCP/ajan çizimlerinde imleç animasyonunun uygulanacağı en fazla şekil sayısı (performans). */
export const CURSOR_MAX_SHAPES = 4;

// Ayrık semantik renk paleti — farklı çizim aileleri üst üste gelince karışmaz.
// v7.9: neon tonlar matlaştırıldı — grafik renkleri de arayüz kimliğiyle aynı ailede.
export const UP = '#2fbb8b', DOWN = '#e26274';            // Destek / Direnç / Yapı
export const OB_UP = '#3fa3ba', OB_DOWN = '#d98246';      // Order Block (camgöbeği / kiremit)
export const FVG_UP = '#7d93c2', FVG_DOWN = '#ab88c4';    // FVG boşlukları (çelik / leylak)
export const TREND_C = '#5aa6d6', CH_C = '#94a3b8';       // Trend (gök mavisi) / Kanal (arduvaz)
export const PAT_C = '#9a8ac2';                           // Formasyon (menekşe)
export const AMBER = '#d3a93f';                           // Likidite / Seviye (altın)
export const BLUE = TREND_C;
export const TOP_Z_INDEX = 10000;                    // Mumların (candleZ=0) her zaman kesin üstünde

const SEMANTIC_COLORS = { bull: UP, bear: DOWN, neutral: BLUE };

// E3: hex (#rrggbb / #rgb) veya semantik renk; verilmezse fiyata göre otomatik.
export function resolveColor(spec, midPrice, price) {
  const raw = typeof spec === 'string' ? spec : (spec?.color ?? spec?.semantic ?? spec?.tone);
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'bull' || s === 'long' || s === 'up') return SEMANTIC_COLORS.bull;
  if (s === 'bear' || s === 'short' || s === 'down') return SEMANTIC_COLORS.bear;
  if (s === 'neutral' || s === 'warn' || s === 'amber') return s === 'neutral' ? SEMANTIC_COLORS.neutral : AMBER;
  if (/^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(s)) return s;
  if (Number.isFinite(midPrice) && Number.isFinite(price)) {
    return midPrice > price * 1.005 ? DOWN : midPrice < price * 0.995 ? UP : BLUE;
  }
  return BLUE;
}

/**
 * v7.3.0 (E2) — Destek/direnç bantlarını birleştirir: fiyat aralığı %40'tan fazla örtüşen bölgeler tek banda iner.
 * Aynı bantta destek+direnç karışırsa kutu "Nötr bölge" olarak işaretlenir; temas sayıları toplanır.
 */
export function mergeZoneBands(zones, { overlap = 0.33 } = {}) {
  const out = [];
  for (const z of [...zones].sort((x, y) => x.low - y.low)) {
    const lo = Number(z.low), hi = Number(z.high);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    const hit = out.find((k) => {
      const inter = Math.min(hi, k.high) - Math.max(lo, k.low);
      return inter > 0 && inter / Math.min(Math.max(1e-9, hi - lo), Math.max(1e-9, k.high - k.low)) >= overlap;
    });
    if (!hit) {
      out.push({ ...z, low: lo, high: hi, sides: new Set([z.side]), from: z.from, to: z.to });
      continue;
    }
    hit.sides.add(z.side);
    hit.low = Math.min(hit.low, lo);
    hit.high = Math.max(hit.high, hi);
    hit.touches = (Number(hit.touches) || 0) + (Number(z.touches) || 0);
    hit.from = Math.min(hit.from ?? z.from, z.from ?? hit.from);
    hit.to = Math.max(hit.to ?? z.to, z.to ?? hit.to);
  }
  return out.map(({ sides, ...k }) => ({
    ...k,
    side: sides.size > 1 ? 'both' : [...sides][0],
    both: sides.size > 1,
    touches: Math.max(2, Math.round(Number(k.touches) || 2)),
  }));
}

/** E2: ≥%70 örtüşen bölgeleri birleştirir; etiketler "+", aralık ortak kutu sınırlarından oluşur. */
export function mergeZones(zones, { overlap = 0.7 } = {}) {
  const out = [];
  for (const z of zones) {
    const lo = z.low, hi = z.high, h = Math.max(1e-9, hi - lo);
    const hit = out.find((k) => {
      const inter = Math.min(hi, k.high) - Math.max(lo, k.low);
      return inter > 0 && inter / Math.min(h, Math.max(1e-9, k.high - k.low)) >= overlap;
    });
    if (!hit) { out.push({ ...z, tags: [z.tag ?? z.name ?? z.side ?? 'Bölge'] }); continue; }
    const tag = z.tag ?? z.name ?? z.side ?? 'Bölge';
    if (!hit.tags.includes(tag)) hit.tags.push(tag);
    hit.low = Math.min(hit.low, lo);
    hit.high = Math.max(hit.high, hi);
    hit.mid = (hit.low + hit.high) / 2;
    hit.touches = Math.max(hit.touches ?? 0, z.touches ?? 0);
    hit.sources = [...(hit.sources ?? []), z];
  }
  return out;
}

const tl = (v) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const span = ({ low, high }) => (tl(low) === tl(high) ? tl(low) : `${tl(low)} – ${tl(high)}`);
const label = (value, color, hAlign = 'left', vAlign = 'center') => ({ value, color, size: 'small', hAlign, vAlign, bold: true });

/**
 * v7.3.0 (E2) — Etiket konumu: SADECE start|mid|end. Başka bir değer sessizce yutulmaz.
 */
export const LABEL_POSITIONS = ['start', 'mid', 'end'];

/** hAlign → Vela native `text.place` ('start'|'middle'|'end'). */
const PLACE_OF = { left: 'start', start: 'start', center: 'middle', mid: 'middle', middle: 'middle', right: 'end', end: 'end' };

/**
 * v7.3.0 — TEK MOTOR: etiket, çizim nesnesinin kendi Vela `text` alanına yazılır.
 * Böylece 1 öğe = 1 geometri + 1 etiket olur (ayrı `text` nesnesi açılmaz, çift etiket/çift geometri bitmiştir).
 * Vela `place`/`side` destekler ve hline/hray etiketlerini `keepLabelInside()` ile otomatik sığdırır.
 */
export function velaTextOf(lbl, labelPosition = null) {
  const t = lbl && typeof lbl === 'object' ? lbl : null;
  if (!t || t.value == null || t.value === '') return null;
  const place = PLACE_OF[String(labelPosition ?? t.hAlign ?? 'end').toLowerCase()] ?? 'end';
  // Canvas'ta vAlign:'top' metni çizginin ALTINA yazar; Vela'da bu `side:'below'`.
  const side = t.vAlign === 'top' ? 'below' : 'above';
  return { value: String(t.value), color: t.color, size: 'small', bold: true, place, side };
}

/** AI çiziminde fiyatın üstündeki "destek" / altındaki "direnç" gibi ters etiketleri düzeltir. */
export function fixZoneLabel(name, midPrice, lastClose) {
  if (!name || !Number.isFinite(midPrice) || !Number.isFinite(lastClose)) return name;
  if (midPrice > lastClose * 1.005 && /destek/i.test(name)) return name.replace(/destek/gi, 'direnç');
  if (midPrice < lastClose * 0.995 && /diren[çc]/i.test(name)) return name.replace(/diren[çc]/gi, 'destek');
  return name;
}

/**
 * 2B piksel-farkında etiket yerleşimi: yalnızca X ve Y ekseninde GERÇEKTEN çakışan
 * etiketleri dikey ayırır; uzak mumlardaki etiketler kendi noktasında kalır.
 */
export function declutter2D(ents, { gapX = 62, gapY = 20, maxShiftY = 64 } = {}) {
  const items = ents.map((e, i) => ({
    i,
    x: e.x ?? i * gapX,
    origY: e.y ?? 0,
    y: e.y ?? 0,
    dir: e.dir ?? 0,
    hidden: Boolean(e.allowHide === false ? false : e.hidden),
  }));
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    for (let attempt = 0; attempt < 5; attempt++) {
      const hit = items.find((other, j) => j < i && !other.hidden && Math.abs(other.x - cur.x) < gapX && Math.abs(other.y - cur.y) < gapY);
      if (!hit) break;
      const push = cur.dir < 0 ? -gapY : cur.dir > 0 ? gapY : (cur.origY <= hit.y ? -gapY : gapY);
      cur.y += push;
    }
    if (ents[i]?.allowHide !== false && Math.abs(cur.y - cur.origY) > maxShiftY) cur.hidden = true;
  }
  return items.sort((a, b) => a.i - b.i).map(({ y, hidden }) => ({ y, hidden }));
}

/** Etiket zamanını görünür aralığın içine sıkıştırır; sola dayalı yazı sağ kenara da taşmaz. */
const clampViewTime = (time, view, hAlign = 'left', price = null, pRange = null) => {
  if (!view || !Number.isFinite(view.from) || !Number.isFinite(view.to) || view.to <= view.from || (time > 1e11) !== (view.to > 1e11)) return time;
  const viewSpan = view.to - view.from;
  let loFrac = hAlign === 'center' ? 0.12 : 0.04;
  if (pRange && price != null && hAlign !== 'right' && price > pRange.max - (pRange.max - pRange.min) * 0.1) loFrac = Math.max(loFrac, 0.18);
  const lo = view.from + viewSpan * loFrac;
  const hi = view.from + viewSpan * (hAlign === 'center' ? 0.9 : hAlign === 'right' ? 0.94 : 0.58);
  return Math.min(hi, Math.max(lo, time));
};

/** Son bardan sonraki gelecek zamanını görünür sağ boşluğa sıkıştırır (ekran dışına taşmayı önler). */
const clampFutureTime = (endTime, bars, view, maxFrac = 0.88) => {
  const step = bars?.length > 1 ? A.barSpanMs(bars) : 86_400_000;
  const target = endTime + 4 * step;
  if (view && Number.isFinite(view.from) && Number.isFinite(view.to) && view.to > view.from) {
    const hi = view.from + (view.to - view.from) * maxFrac;
    const t = Math.min(hi, target);
    // Görünür aralığın sağında boşluk yoksa hedef son mumun gerisine DÖNEMEZ:
    // son mumun ilerisine ekstrapole et (ekran dışı kısmı kırpma/doğrulama dürüstçe raporlar).
    return t > endTime ? t : target;
  }
  return endTime + Math.max(step * 3, 60_000);
};

/** Görünür zaman aralığındaki fiyat aralığı (yoksa son 150 mum). */
const viewPrices = (bars, view) => {
  const w = view ? bars.filter((b) => b.time >= view.from && b.time <= view.to) : [];
  const src = w.length > 5 ? w : bars.slice(-150);
  let lo = Infinity, hi = -Infinity;
  for (const b of src) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high); }
  return { min: lo, max: hi };
};

/** Görünür aralığın fiyat genişliği (yaklaşık grafik yüksekliği 420px kabul edilir). */
const viewRange = (bars) => { let lo = Infinity, hi = -Infinity; for (const b of bars.slice(-150)) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high); } return (hi - lo) || 1; };

export function declutter(ents, range, { gapPx = 30, heightPx = 420, maxShiftPx = 95, blockers = [] } = {}) {
  const gap = (range * gapPx) / heightPx, maxShift = (range * maxShiftPx) / heightPx;
  const items = ents.map((e, i) => ({ i, orig: e.price, price: e.price, fixed: false }));
  for (const b of blockers) if (Number.isFinite(b)) items.push({ i: -1, orig: b, price: b, fixed: true });
  items.sort((x, y) => y.price - x.price);
  const fwd = () => { for (let k = 1; k < items.length; k++) if (!items[k].fixed && items[k].price > items[k - 1].price - gap) items[k].price = items[k - 1].price - gap; };
  fwd();
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (it.fixed) continue;
    for (const f of items) {
      if (!f.fixed) continue;
      if (it.price < f.price && it.price > f.price - gap) it.price = f.price - gap;
      else if (it.price >= f.price && it.price < f.price + gap) it.price = f.price + gap;
    }
  }
  fwd();
  return ents.map((e, i) => {
    const it = items.find((x) => x.i === i);
    const allowHide = e.allowHide !== false;
    return { price: it.price, hidden: allowHide ? Math.abs(it.price - it.orig) > maxShift : false };
  });
}

// ---------- P0: Ekran Koordinat Dönüşümü (bar→x, price→y) & Vektörel Tuval Katmanı ----------

/** İki noktayı görünür dikdörtgene Liang–Barsky ile kırpar; diyagonal çizgiler taşsa bile görünür kalır. */
export function clipSegmentToRect(x1, y1, x2, y2, rect) {
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
  const xmin = rect.left ?? 0, ymin = rect.top ?? 0;
  const xmax = (rect.left ?? 0) + (rect.width ?? 360), ymax = (rect.top ?? 0) + (rect.height ?? 420);
  const dx = x2 - x1, dy = y2 - y1;
  let t0 = 0, t1 = 1;
  const checks = [
    [-dx, x1 - xmin], [dx, xmax - x1],
    [-dy, y1 - ymin], [dy, ymax - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
      else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
  }
  return { x1: x1 + t0 * dx, y1: y1 + t0 * dy, x2: x1 + t1 * dx, y2: y1 + t1 * dy };
}

/** Yedek doğrusal projektör (Vela projektörü olmayan birim testler / ilk kare için). */
export function createLinearProjector(bars = [], view = null, { width = 360, height = 420, rightPad = 0.04 } = {}) {
  const w = Math.max(120, Number(width) || 360);
  const h = Math.max(120, Number(height) || 420);
  const from = Number.isFinite(view?.from) ? view.from : (bars[0]?.time ?? 0);
  const to = Number.isFinite(view?.to) && view.to > from ? view.to : (bars.at(-1)?.time ?? from + 1);
  const pRange = viewPrices(bars, view);
  const minP = Number.isFinite(pRange.min) && Number.isFinite(pRange.max) && pRange.max > pRange.min
    ? pRange.min - (pRange.max - pRange.min) * 0.06 : 0;
  const maxP = Number.isFinite(pRange.min) && Number.isFinite(pRange.max) && pRange.max > pRange.min
    ? pRange.max + (pRange.max - pRange.min) * 0.06 : 100;
  const spanT = Math.max(1, (to - from) * (1 + rightPad));
  return {
    width: w,
    height: h,
    xOf: (t) => ((t - from) / spanT) * (w - 12) + 6,
    yOf: (price, paneId = 'price') => {
      if (paneId && paneId !== 'price') return null;
      return h - ((price - minP) / Math.max(1e-9, maxP - minP)) * (h - 16) - 8;
    },
    pxToPoint: (x, y, paneId = 'price') => ({
      time: from + ((x - 6) / Math.max(1, w - 12)) * spanT,
      price: paneId === 'price' ? minP + ((h - 8 - y) / Math.max(1, h - 16)) * (maxP - minP) : 0,
    }),
    paneRect: (id) => (id === 'price' ? { top: 0, height: h } : null),
  };
}

/**
 * (time, price) veya (bar, price) noktasını ekran CSS piksel koordinatına çevirir (P0).
 * bar verildiyse bars dizisinden gerçek bar zamanını çözer.
 */
export function pointToScreen(pt, proj, bars = [], view = null) {
  if (!pt || typeof pt !== 'object') return null;
  const activeProj = proj && typeof proj.xOf === 'function' && typeof proj.yOf === 'function'
    ? proj : createLinearProjector(bars, view);
  const width = Number(activeProj.width) || 360;
  const height = Number(activeProj.height) || 420;
  const pane = activeProj.paneRect?.('price') ?? { top: 0, height };
  const paneTop = Number.isFinite(pane?.top) ? pane.top : 0;
  const paneHeight = Number.isFinite(pane?.height) && pane.height > 0 ? pane.height : height;

  let time = Number(pt.time);
  if (!Number.isFinite(time) && Number.isFinite(Number(pt.bar)) && bars.length) {
    const rawIdx = Math.round(Number(pt.bar));
    if (rawIdx >= bars.length && rawIdx <= bars.length - 1 + futureBarsAllowed(bars.length)) {
      // Gelecek bar: son mumun ilerisine medyan aralıkla ekstrapole et (senaryo okları).
      time = bars.at(-1).time + (rawIdx - (bars.length - 1)) * A.barSpanMs(bars);
    } else {
      const idx = Math.max(0, Math.min(bars.length - 1, rawIdx));
      time = bars[idx].time;
    }
  }
  const price = Number(pt.price);
  if (!Number.isFinite(time) || !Number.isFinite(price)) return null;

  const x = activeProj.xOf(time);
  const y = activeProj.yOf(price, 'price');
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const inViewport = x >= -1 && x <= width + 1 && y >= paneTop - 1 && y <= paneTop + paneHeight + 1;
  return {
    x, y, time, price,
    inViewport,
    width, height, paneTop, paneHeight,
  };
}

/** Bir çizim nesnesinin ekran geometrisini (bar→x, price→y) hesaplar. */
export function computeScreenGeometry(spec, proj, bars = [], view = null) {
  const type = spec?.type;
  const anchors = Array.isArray(spec?.anchors) ? spec.anchors : [];
  // Katman araçları metni `extra.text` içinde üretir; native Vela nesnesine
  // `_addVela` aktarır. Offscreen geometri de aynı metni görmeli.
  const text = spec?.text ?? spec?.extra?.text ?? null;
  if (!type || !anchors.length) return null;
  const activeProj = proj && typeof proj.xOf === 'function' && typeof proj.yOf === 'function'
    ? proj : createLinearProjector(bars, view);
  const width = Number(activeProj.width) || 360;
  const height = Number(activeProj.height) || 420;
  const pane = activeProj.paneRect?.('price') ?? { top: 0, height };
  const paneTop = Number.isFinite(pane?.top) ? pane.top : 0;
  const paneHeight = Number.isFinite(pane?.height) ? pane.height : height;
  const rect = { left: 0, top: paneTop, width, height: paneHeight };
  const pts = anchors.map((a) => pointToScreen(a, activeProj, bars, view)).filter(Boolean);
  if (!pts.length) return null;

  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  let minX = Math.min(...xs), maxX = Math.max(...xs);
  let minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 4;
  if ((type === 'text' || type === 'note') && text?.value) {
    const halfW = Math.min(120, Math.max(18, String(text.value).length * 3.6 + 8));
    minX -= halfW; maxX += halfW;
    minY -= 14; maxY += 14;
  } else if (type === 'arrow' || type === 'trendline' || type === 'position' || type === 'parallelchannel') {
    minY -= 10; maxY += 10;
  }
  const bbox = {
    x: Math.max(0, minX - pad),
    y: Math.max(paneTop, minY - pad),
    w: Math.max(2, Math.min(width, maxX + pad) - Math.max(0, minX - pad)),
    h: Math.max(2, Math.min(paneTop + paneHeight, maxY + pad) - Math.max(paneTop, minY - pad)),
  };
  const inViewport = paneHeight > 0 && width > 0 && bbox.w > 0 && bbox.h > 0 && maxX >= 0 && minX <= width && maxY >= paneTop && minY <= paneTop + paneHeight;
  return { type, pts, bbox, inViewport, rect, width, height, paneTop, paneHeight, style: spec.style ?? {}, text, extra: spec.extra ?? {} };
}

/** Canvas2D üzerinde dolgulu ok ucu çizer. */
function drawArrowhead(ctx, x1, y1, x2, y2, color, size = 11) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// --- Renk yardımcıları: okunabilirlik (kontrast) ölçülebilir olsun diye açıkça hesaplanır ---
function hexToRgb(hex) {
  const h = String(hex || '').trim().replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
}

/** WCAG bağıl parlaklık (0..1). */
export function luminanceOf(hex) {
  const c = hexToRgb(hex);
  if (!c) return 0;
  const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

/** İki renk arasındaki WCAG kontrast oranı (1..21). Etiket okunabilirliği bununla doğrulanır. */
export function contrastRatio(hexA, hexB) {
  const a = luminanceOf(hexA), b = luminanceOf(hexB);
  const hi = Math.max(a, b), lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

/** Yarı saydam rengi opak zemine bindirir (kontrast ölçümü için). */
export function blendOver(hex, alpha, baseHex = '#0b0f16') {
  const c = hexToRgb(hex) ?? { r: 148, g: 163, b: 184 };
  const b = hexToRgb(baseHex) ?? { r: 11, g: 15, b: 22 };
  const mix = (x, y) => Math.round(x * alpha + y * (1 - alpha));
  const to2 = (n) => n.toString(16).padStart(2, '0');
  return `#${to2(mix(c.r, b.r))}${to2(mix(c.g, b.g))}${to2(mix(c.b, b.b))}`;
}

/** Koyu zeminde okunaklı metin rengi: rengi açar, gerekiyorsa nötr beyaza düşer. */
export function readableTextColor(color, bgHex = '#0b0f16') {
  const light = blendOver(color, 0.62, '#ffffff');
  if (contrastRatio(light, bgHex) >= 4.5) return light;
  return contrastRatio('#f8fafc', bgHex) >= 4.5 ? '#f8fafc' : '#0b0f16';
}

const rrect = (ctx, x, y, w, h, r) => {
  const rr = Math.max(0, Math.min(r, h / 2, w / 2));
  ctx.beginPath();
  // roundRect → arcTo → düz dikdörtgen: test/offscreen bağlamlarında da çalışır.
  if (typeof ctx.roundRect === 'function') { ctx.roundRect(x, y, w, h, rr); return; }
  if (typeof ctx.arcTo === 'function' && rr > 0) {
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
    return;
  }
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
};

/**
 * Vektörel tuval üzerinde okunaklı etiket rozeti çizer.
 * v7.4.0 (BOR-36/37): yuvarlatılmış köşe, hafif gölge, %92 opak zemin ve WCAG AA kontrastlı metin;
 * metin rengi zemine göre otomatik açılır (koyu temada da açık temada da okunur).
 */
function drawBadge(ctx, text, x, y, color, { align = 'center', bg = 'rgba(9,12,18,0.92)', bgSolid = '#0b0f16', size = 11, border = true } = {}) {
  if (!text) return 0;
  const str = String(text);
  ctx.save();
  ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const m = typeof ctx.measureText === 'function' ? ctx.measureText(str) : { width: str.length * 6.4 };
  const tw = Math.max(10, m.width || str.length * 6.4);
  const padX = 6, h = size + 7, radius = 5;
  const boxW = tw + padX * 2;
  let left = align === 'left' ? x : align === 'right' ? x - boxW : x - boxW / 2;
  const cw = ctx.canvas?.width || ctx.canvas?.clientWidth || 360;
  left = Math.max(3, Math.min(Math.max(3, cw - boxW - 3), left));
  const top = Math.max(3, y - h / 2);
  // Gölge: etiket mumların üstünde okunur kalsın.
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = bg;
  rrect(ctx, left, top, boxW, h, radius);
  if (typeof ctx.fill === 'function') ctx.fill(); else if (typeof ctx.fillRect === 'function') ctx.fillRect(left, top, boxW, h);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  if (border) {
    ctx.strokeStyle = blendOver(color, 0.65, bgSolid);
    ctx.lineWidth = 1;
    rrect(ctx, left + 0.5, top + 0.5, boxW - 1, h - 1, radius - 0.5);
    if (typeof ctx.stroke === 'function') ctx.stroke();
  }
  // Sol renk şeridi: hangi aileye ait olduğu tek bakışta anlaşılır.
  ctx.fillStyle = color;
  if (typeof ctx.fillRect === 'function') ctx.fillRect(left + 1.5, top + 3, 2.5, h - 6);
  ctx.fillStyle = readableTextColor(color, bgSolid);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(str, left + padX + 2, top + h / 2 + 0.5);
  ctx.restore();
  return 1;
}

/** Sağ eksende TradingView tarzı fiyat etiketi (dolu renkli pill + kontrast metin). */
function drawPricePill(ctx, value, x, y, color, rect) {
  const str = String(value);
  ctx.save();
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  const m = typeof ctx.measureText === 'function' ? ctx.measureText(str) : { width: str.length * 6.6 };
  const w = Math.max(34, (m.width || 34) + 10);
  const h = 17;
  const left = Math.min(Math.max(0, x - w), Math.max(0, (rect?.width ?? 360) - w));
  const top = Math.min(Math.max(rect?.top ?? 0, y - h / 2), (rect?.top ?? 0) + (rect?.height ?? 200) - h);
  ctx.fillStyle = color;
  rrect(ctx, left, top, w, h, 4);
  if (typeof ctx.fill === 'function') ctx.fill();
  ctx.fillStyle = readableTextColor('#f8fafc', blendOver(color, 1, '#000000')) === '#0b0f16' ? '#0b0f16' : '#ffffff';
  // Dolu zemin üzerinde beyaz/siyah seçimi doğrudan kontrastla yapılır.
  ctx.fillStyle = contrastRatio('#ffffff', color) >= 4.5 ? '#ffffff' : '#0b0f16';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(str, left + w / 2, top + h / 2 + 0.5);
  ctx.restore();
  return 1;
}

/** Tek bir çizim nesnesini gerçek Canvas2D bağlamına çizer ve yapılan çizim işlem sayısını döndürür. */
export function paintVectorObject(ctx, geom, theme = 'dark') {
  if (!ctx || !geom || !geom.pts?.length) return { ops: 0, pixels: 0 };
  const { type, pts, rect, style = {}, text: suppliedText, extra: suppliedExtra } = geom;
  const extra = suppliedExtra ?? {};
  // Doğrudan çağrılarda da katmanların `extra.text` biçimi desteklenmeli.
  const text = suppliedText ?? extra.text ?? null;
  const color = style.lineColor || text?.color || TREND_C;
  const lw = Math.max(2, Number(style.lineWidth) || 2);
  const dashed = style.lineStyle === 'dashed';
  const rightEdge = rect.width - 4;
  let ops = 0;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, rect.top, rect.width, rect.height);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.setLineDash(dashed ? [6, 4] : []);

  const inBounds = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const clampPt = (p) => ({ x: inBounds(p.x, 2, rightEdge), y: inBounds(p.y, rect.top + 2, rect.top + rect.height - 2) });

  if (type === 'box' && pts.length >= 2) {
    const p1 = clampPt(pts[0]), p2 = clampPt(pts[1]);
    const x = Math.min(p1.x, p2.x), y = Math.min(p1.y, p2.y);
    const w = Math.max(4, Math.abs(p2.x - p1.x)), h = Math.max(4, Math.abs(p2.y - p1.y));
    // BOR-37: bölge görünümü — %14 dolgu, 1,5px kenar, üst/alt ince çizgi (daha temiz, daha okunur).
    ctx.fillStyle = style.fillColor || blendOver(color, 0.14, '#0b0f16');
    ctx.globalAlpha = 0.22;
    ctx.fillRect(x, y, w, h); ops++;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, lw);
    ctx.strokeRect(x, y, w, h); ops++;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y);
    ctx.moveTo(x, y + h); ctx.lineTo(x + w, y + h); ctx.stroke(); ops++;
    ctx.globalAlpha = 1;
  } else if ((type === 'hray' || type === 'hline') && pts.length >= 1) {
    const p = clampPt(pts[0]);
    const y = p.y;
    // BOR-38: seviye çizgisi tam genişlik + sağ eksende fiyat pill'i (TradingView davranışı).
    ctx.beginPath();
    ctx.moveTo(type === 'hline' ? 0 : Math.max(0, p.x), y);
    ctx.lineTo(rightEdge, y);
    ctx.stroke(); ops++;
    if (Number.isFinite(pts[0].price)) ops += drawPricePill(ctx, tl(pts[0].price), rightEdge - 2, y, color, rect);
  } else if ((type === 'trendline' || type === 'line') && pts.length >= 2) {
    let p1 = pts[0], p2 = pts[1];
    if (style.extendRight && p2.x !== p1.x) {
      const slope = (p2.y - p1.y) / (p2.x - p1.x);
      const extY = p1.y + slope * (rightEdge - p1.x);
      p2 = { x: rightEdge, y: extY };
    }
    const seg = clipSegmentToRect(p1.x, p1.y, p2.x, p2.y, rect);
    if (seg) {
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke(); ops++;
      if (style.arrowRight || extra.arrowRight) { drawArrowhead(ctx, seg.x1, seg.y1, seg.x2, seg.y2, color); ops++; }
      if (style.arrowLeft || extra.arrowLeft) { drawArrowhead(ctx, seg.x2, seg.y2, seg.x1, seg.y1, color); ops++; }
    }
  } else if (type === 'arrow' && pts.length >= 2) {
    const p1 = pts[0], p2 = pts[1];
    let seg = clipSegmentToRect(p1.x, p1.y, p2.x, p2.y, rect);
    if (!seg) {
      // En azından iki ucu görünür alana sıkıştırarak okun çizilmesini garanti et.
      const c1 = clampPt(p1), c2 = clampPt(p2);
      if (Math.hypot(c2.x - c1.x, c2.y - c1.y) >= 2) seg = { x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y };
    }
    if (seg) {
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke(); ops++;
      drawArrowhead(ctx, seg.x1, seg.y1, seg.x2, seg.y2, color, 12); ops++;
    }
  } else if ((type === 'polyline' || type === 'path') && pts.length >= 2) {
    const cpts = pts.map(clampPt);
    ctx.beginPath();
    ctx.moveTo(cpts[0].x, cpts[0].y);
    for (let i = 1; i < cpts.length; i++) ctx.lineTo(cpts[i].x, cpts[i].y);
    ctx.stroke(); ops++;
    for (const cp of cpts) {
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, 3, 0, Math.PI * 2);
      ctx.fill(); ops++;
    }
    if (style.arrowRight || extra.arrowRight) {
      const a = cpts[cpts.length - 2], b = cpts[cpts.length - 1];
      drawArrowhead(ctx, a.x, a.y, b.x, b.y, color, 11); ops++;
    }
  } else if (type === 'parallelchannel' && pts.length >= 3) {
    const [a, b, c] = pts;
    const offY = c.y - (a.y + b.y) / 2;
    const band = clipSegmentToRect(a.x, a.y + offY, b.x, b.y + offY, rect);
    const main = clipSegmentToRect(a.x, a.y, b.x, b.y, rect);
    if (main && band) {
      ctx.setLineDash([]);
      ctx.fillStyle = style.fillColor || `${color}26`;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.moveTo(main.x1, main.y1);
      ctx.lineTo(main.x2, main.y2);
      ctx.lineTo(band.x2, band.y2);
      ctx.lineTo(band.x1, band.y1);
      ctx.closePath();
      ctx.fill(); ops++;
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.8, lw);
      ctx.beginPath();
      ctx.moveTo(main.x1, main.y1); ctx.lineTo(main.x2, main.y2);
      ctx.moveTo(band.x1, band.y1); ctx.lineTo(band.x2, band.y2);
      ctx.stroke(); ops++;
      ctx.setLineDash([4, 4]);
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo((main.x1 + band.x1) / 2, (main.y1 + band.y1) / 2);
      ctx.lineTo((main.x2 + band.x2) / 2, (main.y2 + band.y2) / 2);
      ctx.stroke(); ops++;
      ctx.globalAlpha = 1;
    }
  } else if (type === 'fibretracement' && pts.length >= 2) {
    const [a, b] = pts;
    const x1 = Math.max(0, Math.min(a.x, b.x)), x2 = rightEdge;
    const ratios = [
      [0, '#94a3b8'], [0.236, '#e26274'], [0.382, '#d98246'],
      [0.5, '#d3a93f'], [0.618, '#2fbb8b'], [0.786, '#5aa6d6'], [1, '#7d93c2'],
    ];
    for (let i = 0; i < ratios.length; i++) {
      const [r, rc] = ratios[i];
      const y = inBounds(b.y + (a.y - b.y) * r, rect.top + 2, rect.top + rect.height - 2);
      if (i > 0) {
        const prevY = inBounds(b.y + (a.y - b.y) * ratios[i - 1][0], rect.top + 2, rect.top + rect.height - 2);
        ctx.fillStyle = rc;
        ctx.globalAlpha = 0.07;
        ctx.fillRect(x1, Math.min(y, prevY), Math.max(10, x2 - x1), Math.abs(y - prevY)); ops++;
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = rc;
      ctx.lineWidth = r === 0.618 || r === 0.5 ? 1.8 : 1.2;
      ctx.setLineDash(r === 0 || r === 1 ? [] : [4, 3]);
      ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); ops++;
      drawBadge(ctx, `%${(r * 100).toFixed(r === 0 || r === 1 ? 0 : 1)}`, x2 - 26, y, rc, { align: 'right' }); ops++;
    }
  } else if (type === 'position' && pts.length >= 3) {
    const [e, s, t] = pts;
    const x1 = Math.max(4, Math.min(rightEdge - 48, e.x));
    const x2 = Math.max(x1 + 40, Math.min(rightEdge, Math.max(s.x, t.x, x1 + 90)));
    const isLong = t.price >= e.price;
    const profitColor = UP, lossColor = DOWN;
    const yEntry = inBounds(e.y, rect.top + 2, rect.top + rect.height - 2);
    const yStop = inBounds(s.y, rect.top + 2, rect.top + rect.height - 2);
    const yTarget = inBounds(t.y, rect.top + 2, rect.top + rect.height - 2);
    ctx.setLineDash([]);
    ctx.fillStyle = profitColor;
    ctx.globalAlpha = 0.22;
    ctx.fillRect(x1, Math.min(yEntry, yTarget), x2 - x1, Math.max(4, Math.abs(yTarget - yEntry))); ops++;
    ctx.fillStyle = lossColor;
    ctx.fillRect(x1, Math.min(yEntry, yStop), x2 - x1, Math.max(4, Math.abs(yStop - yEntry))); ops++;
    ctx.globalAlpha = 1;
    const drawLvl = (y, col, dash) => {
      ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke(); ops++;
    };
    drawLvl(yTarget, profitColor, []);
    drawLvl(yEntry, '#e2e8f0', [4, 3]);
    drawLvl(yStop, lossColor, []);
    const rr = Math.abs(e.price - s.price) > 1e-9 ? Math.abs(t.price - e.price) / Math.abs(e.price - s.price) : 0;
    const dirTxt = isLong ? 'UZUN' : 'KISA';
    // BOR-39: etiketler kutunun içinde çakışmasın — sol hizalı ve dikey olarak kaydırılmış.
    const insideBox = (yy, dy) => {
      const top = Math.min(yTarget, yStop), bottom = Math.max(yTarget, yStop);
      const cand = yy + dy;
      return cand > top + 9 && cand < bottom - 9;
    };
    drawBadge(ctx, `${dirTxt} Hedef ${tl(t.price)} · R:R ${rr.toFixed(1)}`, x1 + 6, insideBox(yTarget, -11) ? yTarget - 11 : yTarget + 11, profitColor, { align: 'left' }); ops++;
    drawBadge(ctx, `Giriş ${tl(e.price)}`, x1 + 6, yEntry - 11 < rect.top + 10 ? yEntry + 11 : yEntry - 11, '#e2e8f0', { align: 'left' }); ops++;
    drawBadge(ctx, `Stop ${tl(s.price)}`, x1 + 6, insideBox(yStop, 11) ? yStop + 11 : yStop - 11, lossColor, { align: 'left' }); ops++;
  } else if ((type === 'note' || type === 'text') && pts.length >= 1) {
    const p = clampPt(pts[0]);
    // v7.3.0: etiketi olmayan nesneye harfi harfine "Not" yazma! Boşsa hiçbir şey boyanmaz.
    const val = String(text?.value ?? extra?.label ?? extra?.tag ?? '').trim();
    if (!val) { ctx.restore(); return { ops: 0, pixels: 0 }; }
    if (type === 'note') {
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fill(); ops++;
    }
    drawBadge(ctx, val, p.x + (type === 'note' ? 4 : 0), p.y - (type === 'note' ? 12 : 0), text?.color || color, { align: text?.hAlign === 'right' ? 'right' : text?.hAlign === 'left' ? 'left' : 'center' }); ops++;
  }

  ctx.setLineDash([]);
  if (text?.value && type !== 'text' && type !== 'note' && type !== 'position') {
    const posChoice = extra?.labelPosition ?? 'mid';
    let lx = pts[0].x, ly = pts[0].y;
    if (pts.length >= 2) {
      const pA = pts[0], pB = pts[pts.length - 1];
      const k = posChoice === 'start' ? 0.08 : posChoice === 'end' ? 0.88 : 0.5;
      lx = pA.x + (pB.x - pA.x) * k;
      ly = pA.y + (pB.y - pA.y) * k - 12;
    }
    const cp = clampPt({ x: lx, y: ly });
    drawBadge(ctx, text.value, cp.x, cp.y, text.color || color, { align: 'center' }); ops++;
  }
  ctx.restore();
  return { ops, pixels: ops > 0 ? Math.max(8, ops * 18) : 0 };
}

/**
 * P0: Aynı kare piksel + nesne doğrulaması.
 * Gerçek Canvas2D varsa getImageData ile nesne kutusundaki gerçek piksel sayısını sayar;
 * yoksa enjekte doğrulayıcıyı veya çizim işlemi + canlı Vela nesne teyidini kullanır.
 */
export function verifySameFrameObjects(objects, {
  chart = null,
  ctx = null,
  frameVerifier = null,
  viewport = { width: 360, height: 420, paneTop: 0, paneHeight: 420 },
} = {}) {
  const liveIds = (() => {
    try { return new Set((chart?.drawings?.all?.() ?? []).map((d) => d.id)); } catch { return new Set(); }
  })();
  const hasLiveStore = Boolean(chart?.drawings && typeof chart.drawings.all === 'function');

  let verifiedCount = 0, inViewportCount = 0, totalPixels = 0;
  const details = objects.map((obj) => {
    const geom = obj.geometry;
    const inViewport = Boolean(geom?.inViewport);
    if (inViewport) inViewportCount++;
    let pixels = 0;
    let passed = false;

    if (typeof frameVerifier === 'function') {
      const res = frameVerifier(obj, { ctx, chart, viewport });
      pixels = Number(res?.pixels ?? 0) || 0;
      passed = Boolean(res?.verified) && inViewport;
    } else if (ctx && typeof ctx.getImageData === 'function' && geom?.bbox) {
      // Gerçek Canvas2D piksel doğrulaması (aynı kare!)
      const dpr = ctx._borsamDpr || 1;
      const bx = Math.max(0, Math.floor((geom.bbox.x - 3) * dpr));
      const by = Math.max(0, Math.floor((geom.bbox.y - 3) * dpr));
      const bw = Math.max(1, Math.min((ctx.canvas?.width ?? 360) - bx, Math.ceil((geom.bbox.w + 6) * dpr)));
      const bh = Math.max(1, Math.min((ctx.canvas?.height ?? 420) - by, Math.ceil((geom.bbox.h + 6) * dpr)));
      try {
        const img = ctx.getImageData(bx, by, bw, bh).data;
        for (let i = 3; i < img.length; i += 4) if (img[i] > 10) pixels++;
        passed = inViewport && obj.paintedOps > 0 && pixels > 0;
      } catch {
        passed = false;
        pixels = 0;
      }
    } else {
      // Headless / mock grafik: çizim işlemi + görünür alan + canlı Vela nesne varlığı
      const liveOk = !hasLiveStore || !obj.velaId || liveIds.has(obj.velaId);
      pixels = inViewport && obj.paintedOps > 0 && liveOk ? (obj.pixelEstimate ?? Math.max(8, obj.paintedOps * 12)) : 0;
      passed = inViewport && obj.paintedOps > 0 && liveOk && pixels > 0;
    }

    if (passed) { verifiedCount++; totalPixels += pixels; }
    return {
      id: obj.velaId ?? obj.id,
      kind: obj.kind ?? obj.spec?.type ?? 'unknown',
      inViewport,
      paintedOps: obj.paintedOps ?? 0,
      paintedPixels: pixels,
      verified: passed,
      bbox: geom?.bbox ?? null,
    };
  });

  const failedCount = objects.length - verifiedCount;
  // v7.3.0 sözleşmesi: `ok = rendered > 0` (kısmi başarı da başarıdır), `verified` ise hepsi-doğrulandı demektir.
  // Böylece `{ok:false, drawn:8}` çelişkisi imkânsız hale gelir.
  const verified = objects.length > 0 && failedCount === 0;
  const ok = verifiedCount > 0;
  return {
    ok,
    drawn: verifiedCount,
    rendered: verifiedCount,
    failed: failedCount,
    verified,
    verification: {
      ok,
      verified,
      objectsCreated: objects.length,
      objectsPainted: verifiedCount,
      objectsFailed: failedCount,
      objectsInViewport: inViewportCount,
      paintedPixels: totalPixels,
      sameFrame: true,
      viewport,
    },
    objects: details,
  };
}

// ---------- Katman Araçları ----------

const TOOLS = {
  destek: {
    title: 'Destek ve direnç', hint: 'Fiyatın birden çok kez döndüğü bölgeler',
    run(bars, add, blockers = [], view = null, proj = null, opts = {}) {
      // B1: bulut get_full_analysis ile birebir aynı bölgeler — opts.sharedZones verilmişse doğrudan onu çiz!
      const z = Array.isArray(opts?.sharedZones) && opts.sharedZones.length
        ? opts.sharedZones.map((x, idx) => {
          const lastT = bars.at(-1)?.time ?? Date.now();
          const firstT = bars[Math.max(0, bars.length - 90)]?.time ?? lastT;
          return {
            side: x.side,
            low: Number(x.low),
            high: Number(x.high),
            mid: Number.isFinite(x.mid) ? Number(x.mid) : (Number(x.low) + Number(x.high)) / 2,
            touches: Number(x.touches) || 2,
            from: Number.isFinite(x.from) ? x.from : firstT,
            to: Number.isFinite(x.to) ? x.to : lastT,
            zoneId: x.zoneId ?? `${x.side === 'support' ? 'D' : 'R'}-${Math.round(Number(x.low) * 100)}-${Math.round(Number(x.high) * 100)}`,
            _idx: idx,
          };
        })
        : A.zoneSet(bars, opts).zones;
      opts._emittedZones = z.map((x) => ({
        side: x.side, low: x.low, high: x.high, touches: x.touches,
        zoneId: x.zoneId ?? `${x.side === 'support' ? 'D' : 'R'}-${Math.round(x.low * 100)}-${Math.round(x.high * 100)}`,
      }));
      if (!z.length) return 'Belirgin bir destek veya direnç bölgesi bulamadım.';
      // v7.3.0 (E2): örtüşen bölgeler TEK kutuya birleşir — 6 yığılmış kutu yerine en fazla 3 net bant.
      const zr = mergeZoneBands(z);
      opts._emittedZones = zr.map((x) => ({
        side: x.side, low: x.low, high: x.high, touches: x.touches,
        zoneId: x.zoneId ?? `${x.side === 'support' ? 'D' : 'R'}-${Math.round(x.low * 100)}-${Math.round(x.high * 100)}`,
      }));
      const placed = declutter(zr.map((x) => ({ price: x.side === 'support' ? x.low : x.high })), viewRange(bars), { blockers, heightPx: proj?.height || 480 });
      const labelTime = bars.at(-Math.min(bars.length - 1, Math.max(8, Math.round(bars.length * 0.14)))).time;
      const end = bars.at(-1);
      const rightTime = clampFutureTime(end.time, bars, view, 0.90);
      zr.forEach((x, i) => {
        const c = (opts?.color || opts?.semantic) ? resolveColor(opts, (x.high + x.low) / 2, end.close) : (x.side === 'support' ? UP : x.side === 'resistance' ? DOWN : CH_C);
        const name = x.side === 'support' ? 'D' : x.side === 'resistance' ? 'R' : 'N';
        const boxStyle = { lineColor: c, lineWidth: 1.5, fillColor: c + '26' };
        const boxAnchors = [{ time: Math.min(x.from, end.time), price: x.high }, { time: Math.max(x.to, rightTime), price: x.low }];
        // 1 bölge = 1 kutu + kendi native etiketi (ayrı 'text' nesnesi yok, çift etiket yok).
        if (placed[i].hidden) add('box', boxAnchors, boxStyle, { tag: name, zone: x });
        else add('box', boxAnchors, boxStyle, { tag: name, zone: x, text: label(`${name} · ${x.touches}× ${span(x)}`, c, 'center', x.side === 'support' ? 'top' : 'bottom') });
      });
      return zr.map((x) => `${x.side === 'support' ? 'Destek' : 'Direnç'} ${span(x)} (${x.touches} temas)`).join('\n');
    },
  },
  trend: {
    title: 'Trend çizgileri', hint: 'Kapanışların kırmadığı alt ve üst çizgi',
    run(bars, add) {
      const t = A.trendLines(bars), out = [];
      for (const [l, c, name] of [[t.support, TREND_C, 'Alt'], [t.resistance, DOWN, 'Üst']]) {
        if (!l) continue;
        const weak = l.touches < 3;
        add('trendline', [{ time: l.p.time, price: l.p.price }, { time: l.q.time, price: l.q.price }], {
          lineColor: weak ? c + 'aa' : c,
          lineWidth: weak ? 1.5 : 2.4,
          lineStyle: weak ? 'dashed' : 'solid',
          extendRight: true,
        });
        out.push(`${name} çizgi bugün ${tl(l.now)} seviyesinde, ${l.slope > 0 ? 'yükseliyor' : 'alçalıyor'} (${l.touches} temas).${weak ? ' İki temas zayıf bir çizgidir; kesikli çizildi.' : ''}`);
      }
      return out.join('\n') || 'Kırılmamış, anlamlı bir trend çizgisi bulamadım.';
    },
  },
  kanal: {
    title: 'Kanal', hint: 'Fiyatın içinde hareket ettiği paralel bant',
    run(bars, add, _blockers = [], view = null) {
      const c = A.channel(bars);
      if (!c) return 'Düzgün bir kanal bulamadım.';
      const a = { time: c.a.time, price: c.a.price };
      const b = { time: Math.max(c.b.time, clampFutureTime(bars.at(-1).time, bars, view, 0.88)), price: c.b.price };
      add('parallelchannel', [a, b, { time: (a.time + b.time) / 2, price: (a.price + b.price) / 2 + c.offset }], { lineColor: CH_C, lineWidth: 1.6, fillColor: CH_C + '1c' });
      return `${c.slope > 0 ? 'Yükselen' : 'Alçalan'} kanal. Alt sınır ${tl(c.lower)}, üst sınır ${tl(c.upper)}.`;
    },
  },
  fibonacci: {
    title: 'Fibonacci', hint: 'Son büyük hareketin geri çekilme oranları',
    run(bars, add) {
      const f = A.fibonacci(bars);
      if (!f) return 'Ölçülecek belirgin bir hareket bulamadım.';
      add('fibretracement', [f.start, f.end], { lineColor: TREND_C, lineWidth: 1.4 });
      return `${tl(f.start.price)} → ${tl(f.end.price)} hareketi ölçüldü. %38,2: ${tl(f.levels[0.382])}, %50: ${tl(f.levels[0.5])}, %61,8: ${tl(f.levels[0.618])}.`;
    },
  },
  yapi: {
    title: 'Piyasa yapısı', hint: 'Yükselen ve alçalan tepe-dipler',
    run(bars, add, _blockers = [], _view = null, proj = null) {
      const st = A.structure(bars);
      if (!st.points.length) return 'Yapıyı okumak için yeterli tepe ve dip yok.';
      const rng = viewRange(bars), pts = st.points.slice(-10);
      const pxH = proj?.height || 480;
      const padPrice = rng * 0.018;
      const hasProj = typeof proj?.xOf === 'function' && typeof proj?.yOf === 'function' && typeof proj?.pxToPoint === 'function';
      if (hasProj) {
        const ents = pts.map((x) => {
          const baseP = x.price + (x.kind === 'high' ? 1 : -1) * padPrice;
          const sx = proj.xOf(x.time);
          const sy = proj.yOf(baseP, 'price');
          return { x: Number.isFinite(sx) ? sx : 0, y: Number.isFinite(sy) ? sy : 0, dir: x.kind === 'high' ? -1 : 1, valid: Number.isFinite(sx) && Number.isFinite(sy), allowHide: false };
        });
        const placed = declutter2D(ents, { gapX: 34, gapY: 18, maxShiftY: 54 });
        pts.forEach((p, i) => {
          if (!ents[i].valid || placed[i].hidden) return;
          const converted = proj.pxToPoint(ents[i].x, placed[i].y, 'price');
          const fallback = p.price + (p.kind === 'high' ? 1 : -1) * padPrice;
          const price = Number.isFinite(converted?.price) && converted.price > 0 ? converted.price : fallback;
          add('text', [{ time: p.time, price }], {}, { text: label(p.label, p.label[0] === 'Y' ? UP : DOWN, 'center', p.kind === 'high' ? 'bottom' : 'top') });
        });
      } else {
        const placed = declutter(pts.map((x) => ({ price: x.price + (x.kind === 'high' ? 1 : -1) * padPrice, allowHide: false })), rng, { heightPx: pxH, gapPx: 22, maxShiftPx: 64 });
        pts.forEach((p, i) => {
          if (placed[i].hidden) return;
          add('text', [{ time: p.time, price: placed[i].price }], {}, { text: label(p.label, p.label[0] === 'Y' ? UP : DOWN, 'center', p.kind === 'high' ? 'bottom' : 'top') });
        });
      }
      const yon = { yukarı: 'Tepeler ve dipler yükseliyor.', aşağı: 'Tepeler ve dipler alçalıyor.', yatay: 'Tepeler ve dipler aynı yönü göstermiyor, yapı kararsız.' }[st.trend];
      const k = st.broke === 'yukarı' ? ` Fiyat son tepeyi (${tl(st.lastHigh)}) aştı.` : st.broke ? ` Fiyat son dibin (${tl(st.lastLow)}) altına indi.` : '';
      return `${yon}${k}\nYT: yükselen tepe, YD: yükselen dip, AT: alçalan tepe, AD: alçalan dip.`;
    },
  },
  formasyon: {
    title: 'Formasyon', hint: 'Üçgen, kama, ikili tepe-dip, omuz baş omuz',
    run(bars, add, blockers = [], view = null, proj = null) {
      const f = A.patterns(bars);
      if (!f.length) return 'Bu zaman diliminde belirgin bir formasyon yok.';
      const intents = [];
      for (const x of f) {
        const c = x.up ? PAT_C : DOWN;
        if (x.path) add('polyline', x.path, { lineColor: c, lineWidth: 2.2 });
        x.lines.forEach(([p, q], i) => {
          add('trendline', [p, q], { lineColor: c, lineWidth: x.path ? 1.4 : 2.2, lineStyle: x.path ? 'dashed' : 'solid' });
          if (!i) intents.push({ x, c, at: p });
        });
      }
      const placed = declutter(intents.map((t) => ({ price: t.at.price })), viewRange(bars), { blockers, heightPx: proj?.height || 480 });
      const pRange = viewPrices(bars, view);
      intents.forEach((t, i) => { if (!placed[i].hidden) add('text', [{ time: clampViewTime(t.at.time, view, 'left', placed[i].price, pRange), price: placed[i].price }], {}, { text: label(t.x.name, t.c, 'left', 'bottom') }); });
      return f.map((x) => `${x.name}: ${x.state}. ${x.level != null ? `Önemli seviye ${tl(x.level)}.` : `Sınırlar ${tl(x.low)} ve ${tl(x.high)}.`}`).join('\n');
    },
  },
  bosluk: {
    title: 'Fiyat boşlukları (FVG)', hint: 'Hızlı hareketin doldurulmamış aralıkları',
    run(bars, add, _blockers = [], view = null) {
      const g = A.fairValueGaps(bars, { max: 4 });
      if (!g.length) return 'Yakında doldurulmamış fiyat boşluğu yok.';
      const rightTime = clampFutureTime(bars.at(-1).time, bars, view, 0.90);
      for (const x of g) {
        const c = x.up ? FVG_UP : FVG_DOWN;
        const startT = x.time;
        add('box', [{ time: startT, price: x.high }, { time: Math.max(startT + A.barSpanMs(bars) * 6, rightTime), price: x.low }], { lineColor: c, lineWidth: 1.4, fillColor: c + '22' });
        add('fairvaluegap', [{ time: x.time, price: x.at }], { lineColor: c, fillColor: c + '1a' });
      }
      return g.map((x) => `${x.up ? 'Yükseliş' : 'Düşüş'} boşluğu ${span(x)}`).join('\n');
    },
  },
  orderblock: {
    title: 'Order block', hint: 'Yapıyı kıran hareketten önceki son ters mum',
    run(bars, add, _blockers = [], view = null) {
      const o = A.orderBlocks(bars, { perSide: 2 });
      if (!o.length) return 'Geçerliliğini koruyan bir order block bulamadım.';
      const rightTime = clampFutureTime(bars.at(-1).time, bars, view, 0.90);
      for (const x of o) {
        const c = x.up ? OB_UP : OB_DOWN;
        add('box', [{ time: x.time, price: x.high }, { time: Math.max(x.time + A.barSpanMs(bars) * 6, rightTime), price: x.low }], { lineColor: c, lineWidth: 1.4, fillColor: c + '24' });
        add('orderblock', [{ time: x.time, price: x.at }], { lineColor: c, fillColor: c + '1f' });
      }
      return o.map((x) => `${x.up ? 'Alım' : 'Satış'} bloğu ${span(x)}`).join('\n');
    },
  },
  likidite: {
    title: 'Likidite', hint: 'Henüz aşılmamış tepe ve dipler',
    run(bars, add) {
      const l = A.liquidity(bars);
      if (!l.length) return 'Yakında alınmamış tepe veya dip yok.';
      for (const x of l) add('liquidity', [{ time: x.time, price: x.price }], { lineColor: AMBER, lineWidth: 1.5 });
      return l.map((x) => `${x.kind === 'high' ? 'Tepe' : 'Dip'} ${tl(x.price)}`).join('\n');
    },
  },
  plan: {
    title: 'Örnek işlem senaryosu', hint: 'Giriş, stop ve hedef kutusu',
    run(bars, add, _blockers = [], view = null, _proj = null, opts = {}) {
      const p = (opts?.sharedPlan && Number.isFinite(opts.sharedPlan.entry) && Number.isFinite(opts.sharedPlan.stop) && Number.isFinite(opts.sharedPlan.target))
        ? opts.sharedPlan
        : A.tradePlan(bars, opts);
      if (!p.ok) return p.reason || 'Yeterli geçmiş veri yok.';
      const t = bars.at(-1).time;
      const end = clampFutureTime(t, bars, view, 0.86);
      const isShort = p.direction === 'short' || p.target < p.entry;
      add('position',
        [{ time: t, price: p.entry }, { time: end, price: p.stop }, { time: end, price: p.target }],
        { lineColor: isShort ? DOWN : UP, lineWidth: 2 },
        { direction: isShort ? 'short' : 'long', showText: true, profitColor: UP, lossColor: DOWN },
      );
      const dirLabel = isShort ? 'Düşüş senaryosu' : 'Yükseliş senaryosu';
      return `${dirLabel}: Giriş ${tl(p.entry)}, stop ${tl(p.stop)} (${p.stopFrom}), hedef ${tl(p.target)} (${p.targetFrom}). Olası kazanç riskin ${Number(p.rr || 0).toFixed(1).replace('.', ',')} katı.\nBu bir örnektir, alım/satım önerisi değildir.`;
    },
  },
  clean: {
    title: 'Temiz görünüm', hint: 'Destek + boşluk + order block + Fibonacci birlikte',
    run(bars, add, blockers = [], view = null, proj = null, opts = {}) {
      const excluded = new Set((Array.isArray(opts?.exclude) ? opts.exclude : []).map((x) => String(x).toLowerCase()));
      return ['destek', 'bosluk', 'orderblock', 'fibonacci']
        .filter((k) => !excluded.has(k))
        .map((k) => `${toolTitle(k)}: ${TOOLS[k].run(bars, add, blockers, view, proj, opts)}`)
        .join('\n');
    },
  },
};

/**
 * Bir AI çizim aracının çizim planını (yalnızca veri, çizim yok) döndürür.
 * Test ve önizleme amaçlıdır; bilinmeyen araç boş plan verir.
 */
export function planTool(id, bars = [], opts = {}) {
  const tool = TOOLS[id];
  if (!tool || typeof tool.run !== 'function') return [];
  const out = [];
  const add = (type, anchors, style = {}, extra = {}) => out.push({ type, anchors, style, extra });
  tool.run(bars, add, [], null, null, opts);
  return out;
}

export const tools = Object.entries(TOOLS).map(([id, t]) => ({ id, title: t.title, hint: t.hint }));
export const isTool = (id) => Object.hasOwn(TOOLS, id);
export const toolTitle = (id) => TOOLS[id]?.title ?? (id === 'ozel' ? 'Hisseye özel çizim' : 'Seviye');

/** E2: trend çizgisi kanal sınırıyla aynıysa çift çizme. */
function duplicateOfChannel(p, channels) {
  if (p?.type !== 'trendline' || p.anchors?.length < 2) return false;
  const [a, b] = p.anchors;
  const timeSpan = Math.max(60_000, Math.abs(b.time - a.time));
  return channels.some((ch) => {
    const c = ch?.anchors;
    if (!Array.isArray(c) || c.length < 3) return false;
    const offset = c[2].price - (c[0].price + c[1].price) / 2;
    const bounds = [
      [{ time: c[0].time, price: c[0].price }, { time: c[1].time, price: c[1].price }],
      [{ time: c[0].time, price: c[0].price + offset }, { time: c[1].time, price: c[1].price + offset }],
    ];
    return bounds.some(([p1, p2]) => {
      const at = (t) => p1.price + ((p2.price - p1.price) * (t - p1.time)) / (p2.time - p1.time || 1);
      const tol = Math.max(0.001, Math.abs(a.price) * 0.005);
      return Math.abs(a.time - p1.time) <= timeSpan * 0.2 && Math.abs(b.time - p2.time) <= timeSpan * 0.2
        && Math.abs(at(a.time) - a.price) <= tol && Math.abs(at(b.time) - b.price) <= tol;
    });
  });
}

export function dedupePlan(plan, live = []) {
  const channels = [
    ...live.filter((d) => d?.type === 'parallelchannel').map((d) => ({ anchors: d.anchors })),
    ...plan.filter((p) => p.type === 'parallelchannel'),
  ];
  return plan.filter((p) => !duplicateOfChannel(p, channels));
}

/** Görünür fiyat aralığına ±%8 payla kırpma penceresi: çizimler y-eksenini şişirmesin (H-04). */
const priceWindow = (bars, view, pad = 0.08) => {
  const w = view ? bars.filter((b) => b.time >= view.from && b.time <= view.to) : [];
  const src = w.length > 5 ? w : bars.slice(-150);
  let lo = Infinity, hi = -Infinity;
  for (const b of src) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high); }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  const padAmt = (hi - lo || Math.abs(hi) * 0.1 || 1) * pad;
  return { min: lo - padAmt, max: hi + padAmt };
};
const clipPlan = (plan, bars, view) => {
  const win = priceWindow(bars, view);
  if (!win) return plan;
  return plan.map((p) => ({
    ...p,
    anchors: (p.anchors ?? []).map((a) => (Number.isFinite(a?.price)
      ? { ...a, price: Math.min(win.max, Math.max(win.min, a.price)) }
      : a)),
  }));
};

/**
 * Son mumun ilerisine izin verilen gelecek bar projeksiyonu (senaryo oku / uzatma çizgisi).
 * 120 bar: görünür sağ boşluğu rahatça doldurur; çok daha büyük indeksler hâlâ `out_of_range`
 * sayılır (ajan yanlış seriye göre indeks uydurmuş olabilir — sessizce kabul edilmez).
 * Worker `validateSketch` ile aynı değerdir.
 */
export const FUTURE_BARS_MAX = 120;

/** Seri uzunluğuna göre EFFECTIVE gelecek payı: serinin ~%25'i (en az 15, en çok 120 bar). */
export const futureBarsAllowed = (n) => Math.min(FUTURE_BARS_MAX, Math.max(15, Math.round((Number(n) || 0) * 0.25)));

/**
 * Dışarıdan (MCP / API) gelen serbest çizim yükünü AutoDraw.sketch() biçimine normalize eder.
 * Koordinatlar ayrı `points` dizisinde veya item içinde (from/to/at/through/points/anchors) gelebilir;
 * `bar` indeksi, epoch ms, ISO tarih veya nokta kimliği (P1, SON vb.) kabul edilir.
 */
export function normalizeSketch(items, rawPoints = [], bars = [], opts = {}) {
  const at = new Map();
  let seq = 0;
  const n = bars.length;
  // v7.3.0: barsBack işareti ne olursa olsun "geriye" kaydırır (eskiden barsBack:-5 ileri sarıp out_of_range veriyordu).
  const offset = Number.isFinite(Number(opts.barsBack)) && Number(opts.barsBack) !== 0 ? -Math.abs(Number(opts.barsBack))
    : Number.isFinite(Number(opts.barsForward)) && Number(opts.barsForward) !== 0 ? Math.abs(Number(opts.barsForward)) : null;
  const fail = [];
  const barIndex = (num) => (offset != null ? n - 1 + offset + num : num); // E4: mutlak veya son bardan göreli
  const barTime = (v, field = 'points') => {
    if (v == null) return null;
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
    const num = Number(v);
    if (!Number.isFinite(num)) { fail.push({ field, reason: 'bad_bar', hint: 'bar alanı tam sayı indeks, ISO tarih veya epoch ms olmalı.' }); return null; }
    if (num > 1e11) return num; // epoch ms (gelecek zaman da olabilir)
    const idx = barIndex(num);
    if (!Number.isInteger(idx) || idx < 0 || n <= 0 || idx > n - 1 + futureBarsAllowed(n)) {
      fail.push({
        field, reason: 'out_of_range', code: 'bar_out_of_range',
        value: num, barsAvailable: n, resolvedIndex: Math.round(idx),
        validRange: offset != null ? [0, Math.max(0, n - 1 + offset)] : [0, Math.max(0, n - 1)],
        futureBarsMax: futureBarsAllowed(n),
        hint: offset != null ? 'barsBack/barsForward verildiği için bar değeri son bardan göreli sayılır; son bardan ileriye sınırlı gelecek projeksiyonu (serinin ~%25\'i, en fazla 120 bar) verilebilir.' : 'bar 0..barsAvailable-1 aralığında mutlak indekstir; son bardan ileriye sınırlı gelecek projeksiyonu (senaryo oku) verilebilir.',
      });
      return null;
    }
    const rIdx = Math.round(idx);
    // Gelecek bar: gerçek mum yok; medyan bar aralığıyla son bardan ileriye ekstrapole et.
    if (rIdx >= n) return bars[n - 1].time + (rIdx - (n - 1)) * A.barSpanMs(bars);
    return bars[rIdx].time;
  };
  const put = (p, field = 'points') => {
    if (!p || typeof p !== 'object') return null;
    const rawId = String(p.id ?? p.bar_id ?? '').trim().toUpperCase();
    const id = rawId || `P${++seq}`;
    const existing = at.get(id);
    const barVal = p.time ?? p.bar ?? p.t ?? p.index;
    let time = barTime(barVal, field) ?? existing?.time ?? null;
    const price = Number(p.price ?? p.y ?? p.level);
    // Yalnızca fiyat verilip bar/time atlanmışsa (ör. level/note) son bara bağla; geçersiz bar indeksi hata üretir!
    if (time == null && barVal == null && Number.isFinite(price) && n > 0) {
      time = bars[n - 1].time;
    }
    if (!Number.isFinite(time) || !Number.isFinite(price)) return existing?.id ?? null;
    const future = n > 0 && time > bars[n - 1].time;
    at.set(id, { id, time, price, kind: p.kind ?? p.purpose ?? null, ...(future ? { future: true } : {}) });
    return id;
  };
  for (const p of (Array.isArray(rawPoints) ? rawPoints : [])) put(p, 'points');

  const ref = (v, field) => {
    if (v == null) return null;
    // v7.3.0: ham bar indeksi (`from: 60`, `at: 120`) artık ölü değil — o barın kapanışına bağlanır.
    if (typeof v === 'number' && Number.isFinite(v) && n > 0) {
      const t = barTime(v, field);
      if (!Number.isFinite(t)) return null;
      const rIdx = Math.round(barIndex(v));
      const idx = Math.max(0, Math.min(n - 1, rIdx));
      const id = rIdx >= n ? `F${rIdx - (n - 1)}` : `B${idx}`;
      if (!at.has(id)) at.set(id, { id, time: t, price: bars[idx].close, kind: 'bar' });
      return id;
    }
    if (typeof v === 'string') {
      if (/^\d{4}-\d{2}-\d{2}/.test(v.trim())) {
        const t = Date.parse(v.trim());
        if (Number.isFinite(t)) {
          const id = `T${t}`;
          if (!at.has(id)) {
            const near = bars.reduce((best, b) => (Math.abs(b.time - t) < Math.abs(best.time - t) ? b : best), bars[0]);
            at.set(id, { id, time: t, price: near?.close ?? 0, kind: 'time' });
          }
          return id;
        }
      }
      const id = v.trim().toUpperCase();
      if (id === 'SON' && !at.has('SON') && n > 0) {
        at.set('SON', { id: 'SON', time: bars[n - 1].time, price: bars[n - 1].close, kind: 'son' });
        return 'SON';
      }
      return at.has(id) ? id : null;
    }
    if (typeof v === 'object') return put(v, field);
    return null;
  };
  const KIND = {
    line: 'line', trend: 'line', trendline: 'line', level: 'level', hline: 'level', hray: 'level',
    zone: 'zone', box: 'zone', rect: 'zone', arrow: 'arrow',
    path: 'path', polyline: 'path', channel: 'channel', parallelchannel: 'channel',
    fib: 'fib', fibonacci: 'fib', fibretracement: 'fib',
    note: 'note', text: 'note', scenario: 'scenario',
    measure: 'measure', measurement: 'measure', highlight: 'highlight', range: 'highlight',
  };
  const TONE = { up: 'up', down: 'down', warn: 'warn', amber: 'warn', long: 'up', short: 'down' };
  const out = [], skipped = [];
  (Array.isArray(items) ? items : []).slice(0, 12).forEach((it, index) => {
    if (!it || typeof it !== 'object') { skipped.push({ index, reason: 'unsupported_kind', field: `items[${index}]` }); return; }
    const startFails = fail.length;
    const rawPts = Array.isArray(it.points) ? it.points : (Array.isArray(it.anchors) ? it.anchors : []);
    const ownPoints = rawPts
      .map((p, pi) => (typeof p === 'object' ? put(p, `items[${index}].points[${pi}].bar`) : ref(p, `items[${index}].points[${pi}]`)))
      .filter(Boolean);
    const kind = KIND[String(it.kind ?? it.type ?? '').toLowerCase()] ?? null;
    let from = ref(it.from, `items[${index}].from`);
    let to = ref(it.to, `items[${index}].to`);
    let atPt = ref(it.at ?? it.price_level, `items[${index}].at`);
    let through = ref(it.through, `items[${index}].through`);

    // A1: points[] tek başına verildiğinde kind'e göre from/to/at/through türet; sessizce atlanmasın!
    if (kind === 'channel' && ownPoints.length >= 3) {
      if (!from) from = ownPoints[0];
      if (!to) to = ownPoints[1];
      if (!through) through = ownPoints[2];
    } else if (kind === 'scenario') {
      if (ownPoints.length >= 2) {
        if (!from) from = ownPoints[0];
        if (!to) to = ownPoints[1];
      } else if (ownPoints.length === 1 && !to) {
        to = ownPoints[0];
      }
      if (!to && atPt) to = atPt;
    } else if (kind === 'note') {
      if (!atPt) atPt = ownPoints[0] ?? from ?? to ?? null;
    } else if (kind === 'highlight') {
      // v7.6: aralık fromBar/toBar veya fromTime/toTime ile de verilebilir (fiyat o barın kapanışı olur; render görünür aralığı kullanır).
      if (!from && it.fromBar != null) from = ref(it.fromBar, `items[${index}].fromBar`);
      if (!to && it.toBar != null) to = ref(it.toBar, `items[${index}].toBar`);
      const asRef = (v, f) => (typeof v === 'number' && v > 1e11 ? ref(new Date(v).toISOString(), f) : ref(v, f));
      if (!from && it.fromTime != null) from = asRef(it.fromTime, `items[${index}].fromTime`);
      if (!to && it.toTime != null) to = asRef(it.toTime, `items[${index}].toTime`);
      if (ownPoints.length >= 2) { if (!from) from = ownPoints[0]; if (!to) to = ownPoints[1]; }
    } else if (ownPoints.length >= 2) {
      if (!from) from = ownPoints[0];
      if (!to) to = ownPoints.at(-1);
      if (!atPt && kind === 'level') atPt = ownPoints[0];
    } else if (ownPoints.length === 1) {
      if (!atPt) atPt = ownPoints[0];
      if (!from && (kind === 'level' || kind === 'note')) from = ownPoints[0];
    }

    const rawProb = Number(it.probability);
    const probability = Number.isFinite(rawProb)
      ? (rawProb > 1 && rawProb <= 100 ? rawProb / 100 : Math.max(0, Math.min(1, rawProb)))
      : null;

    // v7.3.0 (sıkı doğrulama): labelPosition SADECE start|mid|end. Geçersiz değer sessizce yutulmaz.
    if (it.labelPosition != null && it.labelPosition !== '') {
      const lp = String(it.labelPosition).trim().toLowerCase();
      if (!LABEL_POSITIONS.includes(lp)) {
        skipped.push({
          index, kind, reason: 'invalid_enum', code: 'invalid_label_position',
          field: `items[${index}].labelPosition`, value: it.labelPosition,
          allowed: LABEL_POSITIONS,
          hint: 'Etiket konumu start | mid | end olmalı ("left" gibi değerler reddedilir).',
        });
        return;
      }
    }

    // v7.4.0 (BOR-09): labelAnchor yalnız axis|inside|auto; geçersiz değer sessizce yutulmaz.
    const LABEL_ANCHORS = ['axis', 'inside', 'auto'];
    if (it.labelAnchor != null && it.labelAnchor !== '') {
      const la = String(it.labelAnchor).trim().toLowerCase();
      if (!LABEL_ANCHORS.includes(la)) {
        skipped.push({
          index, kind, reason: 'invalid_enum', code: 'invalid_label_anchor',
          field: `items[${index}].labelAnchor`, value: it.labelAnchor, allowed: LABEL_ANCHORS,
          hint: 'Etiket çapası axis (sağ eksen) | inside (çizim içi) | auto olmalı.',
        });
        return;
      }
    }
    // v7.4.0 (BOR-08): level/zone için span: "viewport" (tam genişlik) | "visible" | sayı (bar).
    const rawSpan = it.span;
    let spanMode = null;
    if (rawSpan != null && rawSpan !== '') {
      const sm = typeof rawSpan === 'string' ? rawSpan.trim().toLowerCase() : rawSpan;
      if (typeof sm === 'string' && !['viewport', 'visible', 'candles'].includes(sm)) {
        skipped.push({
          index, kind, reason: 'invalid_enum', code: 'invalid_span',
          field: `items[${index}].span`, value: rawSpan, allowed: ['viewport', 'visible', 'candles'],
          hint: 'span "viewport" (tam genişlik), "visible" (görünür alan) veya bar sayısı olmalı.',
        });
        return;
      }
      spanMode = sm;
    }
    // v7.4.0 (BOR-41): dejenere geometri (aynı bar + aynı fiyat) sessizce "çizildi" sayılmaz.
    const ptPrice = (id) => (id && at.get(id) ? at.get(id).price : null);
    const ptTime = (id) => (id && at.get(id) ? at.get(id).time : null);
    if (from && to && ptPrice(from) === ptPrice(to) && ptTime(from) === ptTime(to)) {
      skipped.push({
        index, kind, reason: 'degenerate_geometry', code: 'degenerate_geometry',
        field: `items[${index}]`,
        hint: 'İki nokta aynı bar ve aynı fiyatta; çizgi/ok sıfır uzunlukta olur. Farklı bar veya fiyat verin.',
      });
      return;
    }

    const item = {
      index,
      kind,
      from,
      to,
      at: atPt,
      through,
      points: ownPoints,
      label: String(it.label ?? it.name ?? it.text ?? it.note ?? '').trim().slice(0, 40),
      tone: TONE[String(it.tone ?? '').toLowerCase()] ?? null,
      color: it.color ?? it.semantic ?? null,
      semantic: it.semantic ?? null,
      dashed: Boolean(it.dashed),
      labelPosition: it.labelPosition != null && it.labelPosition !== '' ? String(it.labelPosition).trim().toLowerCase() : null,
      probability,
      extend: it.extend,
      labelAnchor: it.labelAnchor != null && it.labelAnchor !== '' ? String(it.labelAnchor).trim().toLowerCase() : null,
      spanMode,
      maxLines: Number.isFinite(Number(it.maxLines)) ? Math.max(1, Math.min(3, Math.round(Number(it.maxLines)))) : null,
      // v7.3.0: zone için açıkça verilen gerçek fiyat sınırları (verilmezse nokta fiyatlarından türetilir).
      low: Number.isFinite(Number(it.low)) ? Number(it.low) : null,
      high: Number.isFinite(Number(it.high)) ? Number(it.high) : null,
    };

    if (kind === 'measure') {
      const m1 = at.get(item.from) ?? at.get(ownPoints[0]);
      const m2 = at.get(item.to) ?? at.get(ownPoints[1]);
      if (!m1 || !m2) {
        skipped.push({ index, kind, reason: 'measure_needs_two_points', code: 'measure_needs_two_points', field: `items[${index}]`, hint: 'Ölçüm için from ve to noktaları (veya 2 elemanlı points) verin.' });
        return;
      }
      item.from = m1.id; item.to = m2.id; item.points = [m1.id, m2.id];
    }
    if (kind === 'highlight') {
      const h1 = at.get(item.from) ?? at.get(ownPoints[0]);
      const h2 = at.get(item.to) ?? at.get(ownPoints[1]);
      if (!h1 || !h2) {
        skipped.push({ index, kind, reason: 'highlight_needs_range', code: 'highlight_needs_range', field: `items[${index}]`, hint: 'Vurgulama için from/to veya fromBar/toBar verin.' });
        return;
      }
      item.from = h1.id; item.to = h2.id; item.points = [h1.id, h2.id];
    }
    if (!kind) { skipped.push({ index, kind: it.kind ?? null, reason: 'unsupported_kind', field: `items[${index}].kind` }); return; }
    // v7.3.0: note metni zorunlu — boş metin anlamsız "Not" yazısı üretiyordu.
    if (kind === 'note' && !item.label) {
      skipped.push({
        index, kind, reason: 'missing_label', code: 'missing_label', field: `items[${index}].label`,
        hint: 'Not için label zorunlu (boş metin anlamsız "Not" yazısı üretiyordu).',
      });
      return;
    }
    if (!item.points.length && !item.from && !item.to && !item.at && !item.through) {
      if (item.kind === 'note' && n > 0) {
        const sonId = ref('SON', `items[${index}].at`);
        item.at = sonId;
      } else {
        const f = fail.slice(startFails).at(-1);
        skipped.push({
          index, kind, reason: f?.reason ?? 'bad_bar', field: f?.field ?? `items[${index}].points`,
          ...(f?.code ? { code: f.code } : {}),
          ...(f?.barsAvailable != null ? { barsAvailable: f.barsAvailable } : {}),
          ...(f?.validRange ? { validRange: f.validRange } : {}),
          ...(f?.futureBarsMax != null ? { futureBarsMax: f.futureBarsMax } : {}),
          ...(f?.value != null ? { value: f.value } : {}),
          ...(f?.hint ? { hint: f.hint } : {}),
        });
        return;
      }
    }
    if (item.kind === 'arrow') {
      const p1 = item.points.length >= 2 ? at.get(item.points[0]) : at.get(item.from) ?? at.get(item.at);
      const p2 = item.points.length >= 2 ? at.get(item.points[1]) : at.get(item.to) ?? (at.get(item.from) ? at.get(item.at) : null);
      if (!p1 || !p2 || (p1.time === p2.time && p1.price === p2.price)) {
        skipped.push({ index, kind, reason: 'bad_bar', field: `items[${index}].points` });
        return;
      }
      item.from = p1.id; item.to = p2.id;
      item.points = [p1.id, p2.id];
    }
    if (item.kind === 'channel') {
      const p1 = at.get(item.from), p2 = at.get(item.to), p3 = at.get(item.through);
      if (!p1 || !p2 || !p3) {
        skipped.push({
          index, kind, reason: 'needs_from_to_through', field: `items[${index}]`,
          hint: 'Kanal için from, to ve through noktaları (veya 3 elemanlı points dizisi) gerekir.',
          example: { kind: 'channel', from: { bar: Math.max(0, n - 40), price: 300 }, to: { bar: Math.max(1, n - 10), price: 320 }, through: { bar: Math.max(0, n - 25), price: 315 }, label: 'Kanal' },
        });
        return;
      }
    }
    out.push(item);
  });
  return { items: out, points: [...at.values()], skipped, failures: fail };
}

const lerpPt = (a, b, k) => ({ time: a.time + (b.time - a.time) * k, price: a.price + (b.price - a.price) * k });

/** Hangi çizimlerin bizden geldiğini tutar; aynı araç yeniden çalışınca eskisini kaldırır. */
export class AutoDraw {
  constructor(getChart, store = {}) {
    this.getChart = getChart;
    this.owned = store;
    this.vectorObjects = [];
    this.lastReport = null;
    this._overlayCanvas = null;
    this._overlayCtx = null;
  }

  active() {
    const live = new Set(this.getChart().drawings.all().map((d) => d.id));
    return Object.keys(this.owned).filter((k) => this.owned[k].some((id) => live.has(id)));
  }

  /**
   * v7.3.0 (TEK MOTOR) — Doğrulama tuvali artık **ekran dışı** (offscreen) bir Canvas2D'dir:
   * DOM'a eklenmez, görünmez, pan/zoom'da donup Vela ile çakışmaz. Tek görünür motor Vela native'dir.
   * Piksel doğrulaması (aynı kare) için yalnız belleğe boyanır.
   */
  _ensureVectorCanvas(width, height) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    // Eski sürümlerden kalan görünür katmanı temizle (v7.2.0 çift çizim kaynağı).
    try {
      const legacy = document.getElementById?.('borsam-vector-canvas');
      if (legacy) legacy.remove?.();
    } catch { /* yoksay */ }
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    if (!this._overlayCanvas) {
      const cv = document.createElement('canvas');
      cv.id = 'borsam-verify-canvas';
      cv.setAttribute('aria-hidden', 'true');
      try { cv.setAttribute('data-borsam-role', 'verify-offscreen'); } catch { /* yoksay */ }
      this._overlayCanvas = cv;
      this._overlayCtx = null;
    }
    const cv = this._overlayCanvas;
    const nextW = Math.max(1, Math.round(width * dpr));
    const nextH = Math.max(1, Math.round(height * dpr));
    if (cv.width !== nextW || cv.height !== nextH) {
      cv.width = nextW;
      cv.height = nextH;
      this._overlayCtx = null;
    }
    if (!this._overlayCtx) {
      const ctx = cv.getContext?.('2d');
      if (!ctx) return null;
      ctx.setTransform?.(dpr, 0, 0, dpr, 0, 0);
      ctx._borsamDpr = dpr;
      this._overlayCtx = ctx;
    }
    return this._overlayCtx;
  }

  _clearVectorCanvas() {
    this.vectorObjects = [];
    if (this._overlayCtx && this._overlayCanvas) {
      try {
        const dpr = this._overlayCtx._borsamDpr || 1;
        this._overlayCtx.save?.();
        this._overlayCtx.setTransform?.(1, 0, 0, 1, 0, 0);
        this._overlayCtx.clearRect?.(0, 0, this._overlayCanvas.width, this._overlayCanvas.height);
        this._overlayCtx.setTransform?.(dpr, 0, 0, dpr, 0, 0);
        this._overlayCtx.restore?.();
      } catch { /* yoksay */ }
    }
  }

  /** Vela kare döngüsünü eşzamanlı boyamaya zorlar (animator.active takılı kalmasın!). */
  forceFramePaint() {
    try {
      const rr = this.getChart()?.renderer?.renderer;
      if (!rr) return false;
      const wasActive = !!rr.animator?.active;
      if (wasActive) rr.animator.stop?.();
      // v7.6.1: canlı-bar easing'i (animLiveBar) açıkken boyama anında son bar "yumuşatılmış"
      // değerlerle değiştirilir; mumlar gerçek değerlerden, fiyat çizgisi yumuşatılmış
      // değerden çizildiği için çizgi mum kapanışından ayrılıyordu. Easing'i kapatıp eşitliyoruz.
      try {
        rr.animLiveBar?.set?.(0);
        const lb = rr.bars?.at?.(-1);
        if (lb) rr.syncLiveEase?.(lb);
      } catch { /* yoksay */ }
      rr.computeScales?.();
      rr.paintData?.();
      rr.userDrawings?.render?.();
      if (wasActive) rr.animator.start?.();
      return true;
    } catch { return false; }
  }

  remove(tool) {
    const ids = this.owned[tool] ?? [], live = new Set(this.getChart().drawings.all().map((d) => d.id));
    delete this.owned[tool];
    const gone = ids.filter((id) => live.has(id));
    if (gone.length) this.getChart().drawings.removeMany(gone);
    if (tool === 'ozel' || this.vectorObjects.some((o) => o.tool === tool)) {
      const goneSet = new Set(ids);
      this.vectorObjects = this.vectorObjects.filter((o) => o.tool !== tool && !goneSet.has(o.velaId));
    }
    return gone.length > 0;
  }

  /** Verilen ID listesini grafikten güvenli biçimde geri alır (Durdur / sembol değişimi). */
  rollbackIds(ids) {
    if (!ids?.length) return;
    try {
      const d = this.getChart().drawings;
      const live = new Set(d.all().map((x) => x.id));
      const gone = ids.filter((id) => live.has(id));
      if (gone.length) d.removeMany(gone);
    } catch { /* sessiz */ }
    const rm = new Set(ids);
    this.vectorObjects = this.vectorObjects.filter((o) => !rm.has(o.velaId));
    for (const k of Object.keys(this.owned)) {
      this.owned[k] = this.owned[k].filter((id) => !rm.has(id));
      if (!this.owned[k].length) delete this.owned[k];
    }
  }

  /** Vela'nın gerçek piksel koordinat projektörü (yoksa null). */
  projector() {
    try { return this.getChart()?.renderer?.renderer?.drawingProjector?.() ?? null; } catch { return null; }
  }

  /** Üst katmanlı (zIndex: 10000) Vela çizimi ekler. */
  /**
   * Ajan/MCP çizimleri için yumuşak giriş: şekil önce çökmüş (tek noktada) oluşturulur,
   * sonra hedef uçlara ease-out ile büyür. `index` ile kademeli gecikme verilir; toplam
   * süre ~600 ms ile sınırlıdır. Hareket azaltma tercihinde animasyon yapılmaz (null döner).
   */
  _growIn(x, anchors, { index = 0, count = 1, signal = null } = {}) {
    if (!x || !Array.isArray(anchors) || !anchors.length) return null;
    const policy = createMotionPolicy();
    if (policy.prefersReduced()) return null;
    const to = anchors.map(({ time, price }) => ({ time, price }));
    const from = to.map(() => ({ ...to[0] }));
    const d = this.getChart().drawings;
    try { d.update(x.id, { anchors: from }); } catch { return null; }
    const stagger = Math.min(80, Math.floor(600 / Math.max(1, count)));
    const delay = Math.min(index * stagger, 600);
    return (async () => {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (signal?.aborted) return;
      await animateAnchors({
        from, to, duration: 260, signal, policy,
        onFrame: (anchors2) => { try { d.update(x.id, { anchors: anchors2 }); } catch { /* silinmiş nesne */ } },
      });
    })().catch(() => { /* iptal veya silinmiş nesne: son kare zaten hedefte */ });
  }

  _addVela(type, payload) {
    const d = this.getChart().drawings;
    const extra = payload.extra ? { ...payload.extra } : null;
    let velaText = payload.text;
    if (extra && extra.text && !velaText) {
      velaText = extra.text;
      delete extra.text;
    }
    const style = payload.style ? { ...payload.style } : undefined;
    if (type === 'arrow' && style) {
      style.arrowRight = style.arrowRight !== false;
      style.lineWidth = Math.max(2, Number(style.lineWidth) || 2);
    }
    // v7.3.0: etiket her zaman Vela native biçimine normalize edilir (place/side) — çift etiket yok.
    const nativeText = velaText
      ? (velaText.place ? velaText : velaTextOf(velaText, payload.labelPosition ?? extra?.labelPosition ?? null))
      : null;
    const { extra: _ex, text: _tx, labelPosition: _lp, ...rest } = payload;
    const opts = {
      ...rest,
      zIndex: TOP_Z_INDEX,
      ...(style ? { style } : {}),
      ...(nativeText ? { text: nativeText } : {}),
      ...(extra && Object.keys(extra).length ? { extra } : {}),
    };
    return d.add(type, opts);
  }

  /**
   * Aynı karede tüm çizilen nesneleri ekran koordinatına çevirir (bar→x, price→y),
   * vektörel tuvale boyar ve nesne/piksel doğrulaması yapar (P0).
   */
  verifyAndPaintFrame(toolKey, specs, bars, { frameVerifier = null, projOverride = null, ownedIds = null } = {}) {
    const view = this.view();
    const proj = projOverride ?? this.projector() ?? createLinearProjector(bars, view);
    const width = Number(proj?.width) || 360;
    const height = Number(proj?.height) || 420;
    const pane = proj?.paneRect?.('price') ?? { top: 0, height };
    const paneTop = Number.isFinite(pane?.top) ? pane.top : 0;
    const paneHeight = Number.isFinite(pane?.height) && pane.height > 0 ? pane.height : height;

    const ctx = this._ensureVectorCanvas(width, height);
    if (ctx && this._overlayCanvas) {
      ctx.save?.();
      const dpr = ctx._borsamDpr || 1;
      ctx.setTransform?.(1, 0, 0, 1, 0, 0);
      ctx.clearRect?.(0, 0, this._overlayCanvas.width, this._overlayCanvas.height);
      ctx.setTransform?.(dpr, 0, 0, dpr, 0, 0);
      ctx.restore?.();
    }

    const chart = this.getChart();
    const createdObjects = [];
    const ids = ownedIds ?? this.owned[toolKey] ?? (this.owned[toolKey] = []);
    const prevVec = this.vectorObjects.filter((o) => o.tool !== toolKey);

    for (const item of specs) {
      const geometry = computeScreenGeometry(item, proj, bars, view);
      let paintedOps = 0, pixelEstimate = 0;
      if (ctx && geometry && geometry.inViewport) {
        const p = paintVectorObject(ctx, geometry);
        paintedOps = p.ops;
        pixelEstimate = p.pixels;
      } else if (geometry && geometry.inViewport) {
        // Headless / birim test Canvas2D yok: ekran geometrisi geçerliyse çizim işlemi sayılır.
        paintedOps = Math.max(1, (geometry.pts?.length ?? 1) + 1);
        pixelEstimate = paintedOps * 16;
      }
      const obj = {
        id: item.velaId ?? `vec_${createdObjects.length + 1}`,
        velaId: item.velaId ?? null,
        tool: toolKey,
        kind: item.kind ?? item.type,
        spec: item,
        geometry,
        paintedOps,
        pixelEstimate,
      };
      createdObjects.push(obj);
    }
    this.vectorObjects = [...prevVec, ...createdObjects];
    this.forceFramePaint();

    const ver = verifySameFrameObjects(createdObjects, {
      chart,
      ctx,
      frameVerifier,
      viewport: { width, height, paneTop, paneHeight },
    });
    // ownedIds yeni işlem ID'lerini verirse önceki append kayıtlarını silme.
    if (!ids.length && ownedIds == null) delete this.owned[toolKey];
    this.lastReport = { ...ver, ids: [...ids], createdCount: createdObjects.length };
    return this.lastReport;
  }

  /** Eski/test çağrıları için doğrudan senkron çalıştırma. */
  run(tool, allBars, { clipToViewport = true, options = {}, frameVerifier = null, append = true, replace = false } = {}) {
    const shouldAppend = append !== false && replace !== true;
    const previousIds = shouldAppend ? [...(this.owned[tool] ?? [])] : [];
    const ids = [];
    if (!shouldAppend) this.remove(tool);
    const bars = A.cleanTail(allBars).bars;
    if (bars.length < 20) {
      this.lastReport = { drawn: 0, rendered: 0, verified: false, reason: 'no_pattern', failures: [{ reason: 'no_pattern', field: 'bars' }] };
      return 'Analiz için yeterli mum yok. Daha uzun geçmişi olan bir zaman dilimi seç.';
    }
    const view = this.view();
    const proj = this.projector();
    const plan = [];
    const text = TOOLS[tool].run(bars, (type, anchors, style, extra = {}) => {
      plan.push({ type, anchors: anchors.map((p) => ({ ...p })), style, extra });
    }, this.blockers(), view, proj, options);
    const emittedZones = options._emittedZones ?? null;
    if (!plan.length) {
      this.lastReport = { drawn: 0, rendered: 0, verified: false, reason: 'no_pattern', zones: emittedZones };
      return text;
    }
    const items = clipToViewport ? clipPlan(dedupePlan(plan, this.getChart().drawings.all()), bars, view) : dedupePlan(plan, this.getChart().drawings.all());
    const specs = [];
    for (const p of items) {
      const x = this._addVela(p.type, { anchors: p.anchors, ...(p.style ? { style: p.style } : {}), ...(p.extra ? { extra: p.extra } : {}) });
      if (x) ids.push(x.id);
      specs.push({ ...p, kind: p.type, velaId: x?.id ?? null });
    }
    this.owned[tool] = [...previousIds, ...ids];
    const ver = this.verifyAndPaintFrame(tool, specs, bars, { frameVerifier, projOverride: proj, ownedIds: ids });
    if (!ids.length && !shouldAppend) delete this.owned[tool];
    this.lastReport = { ...ver, zones: emittedZones, summary: text };
    return text;
  }

  /**
   * Hem UI (canlı imleçli) hem MCP (instant:true ile hızlı + imleçsiz + aynı kare doğrulamalı) çalıştırma.
   */
  async runAnimated(tool, allBars, cursor = null, { signal = null, onProgress = null, clipToViewport = true, options = {}, instant = false, frameVerifier = null, append = true, replace = false } = {}) {
    const shouldAppend = append !== false && replace !== true;
    const previousIds = shouldAppend ? [...(this.owned[tool] ?? [])] : [];
    const ids = [];
    if (!shouldAppend) this.remove(tool);
    if (cursor && (instant || !cursor.calm)) cursor.clear?.();
    const bars = A.cleanTail(allBars).bars;
    if (bars.length < 20) {
      this.lastReport = { drawn: 0, rendered: 0, verified: false, reason: 'no_pattern', failures: [{ reason: 'no_pattern', field: 'bars' }] };
      return 'Analiz için yeterli mum yok. Daha uzun geçmişi olan bir zaman dilimi seç.';
    }
    const view = this.view();
    const proj = this.projector();
    const plan = [];
    const text = TOOLS[tool].run(bars, (type, anchors, style, extra = {}) => {
      plan.push({ type, anchors: anchors.map((p) => ({ ...p })), style, extra });
    }, this.blockers(), view, proj, options);
    const emittedZones = options._emittedZones ?? null;
    if (!plan.length) {
      this.lastReport = { drawn: 0, rendered: 0, verified: false, reason: 'no_pattern', zones: emittedZones };
      return text;
    }
    const drawings = clipToViewport ? clipPlan(dedupePlan(plan, this.getChart().drawings.all()), bars, view) : dedupePlan(plan, this.getChart().drawings.all());

    const shapes = drawings.filter((p) => p.type !== 'text');
    const labels = drawings.filter((p) => p.type === 'text');
    const specs = [];
    const d = () => this.getChart().drawings;

    const grows = [];
    let growCount = 0;
    try {
      // Performans sınırı: imleç animasyonu en fazla CURSOR_MAX_SHAPES şekilde kullanılır;
      // daha yoğun çizimde şekiller yalnızca yumuşak büyüme ile açılır (Vela her karede güncellenmez).
      const useCursor = !instant && Boolean(cursor) && shapes.length <= CURSOR_MAX_SHAPES;
      if (useCursor && shapes.length) {
        const scanPts = shapes.map((s) => s.anchors[0]).filter(Boolean).slice(0, 4);
        onProgress?.({ stage: 'scan', done: 0, total: shapes.length });
        await cursor.scan(scanPts, bars, { label: `${toolTitle(tool)} tespit edildi`, signal, perMs: 70 });
      }

      for (let i = 0; i < shapes.length; i++) {
        if (signal?.aborted) { this.rollbackIds(ids); this.lastReport = { drawn: 0, rendered: 0, verified: false, aborted: true }; return 'Çizim durduruldu.'; }
        const s = shapes[i];
        onProgress?.({ stage: 'draw', done: i + 1, total: shapes.length });
        const tone = s.style?.lineColor === UP ? 'up' : s.style?.lineColor === DOWN ? 'down' : s.style?.lineColor === AMBER ? 'warn' : '';
        const dragLabel = `${toolTitle(tool)} (${i + 1}/${shapes.length})`;

        if (useCursor && (s.type === 'box' || s.type === 'trendline' || s.type === 'fibretracement' || s.type === 'arrow') && s.anchors.length >= 2) {
          const [p1, p2] = s.anchors;
          const x = this._addVela(s.type, { anchors: [p1, p1], ...(s.style ? { style: s.style } : {}), ...(s.extra ? { extra: s.extra } : {}) });
          if (x) {
            ids.push(x.id);
            await cursor.dragShape(p1, p2, bars, {
              label: dragLabel, duration: s.type === 'box' ? 320 : 280, signal, tone,
              onProgress: (k) => {
                if (signal?.aborted) return;
                try { d().update(x.id, { anchors: [p1, lerpPt(p1, p2, k)] }); } catch { /* sessiz */ }
              },
            });
            if (!signal?.aborted) {
              try { d().update(x.id, { anchors: [p1, p2], zIndex: TOP_Z_INDEX, ...(s.style ? { style: s.style } : {}) }); } catch { /* sessiz */ }
            }
            specs.push({ ...s, kind: s.type, velaId: x.id });
          }
        } else if (useCursor && s.type === 'parallelchannel' && s.anchors.length >= 3) {
          const [p1, p2, p3] = s.anchors;
          const x = this._addVela(s.type, { anchors: [p1, p1, p1], ...(s.style ? { style: s.style } : {}), ...(s.extra ? { extra: s.extra } : {}) });
          if (x) {
            ids.push(x.id);
            await cursor.dragShape(p1, p2, bars, {
              label: dragLabel, duration: 280, signal, tone,
              onProgress: (k) => {
                if (signal?.aborted) return;
                const q = lerpPt(p1, p2, k);
                try { d().update(x.id, { anchors: [p1, q, q] }); } catch { /* sessiz */ }
              },
            });
            if (!signal?.aborted) {
              await cursor.moveTo(p3, bars, {
                label: 'Kanal genişliği', duration: 220, signal, tone, dragging: true,
                onFrame: (k) => {
                  if (signal?.aborted) return;
                  try { d().update(x.id, { anchors: [p1, p2, lerpPt(p2, p3, k)] }); } catch { /* sessiz */ }
                },
              });
              try { d().update(x.id, { anchors: [p1, p2, p3], zIndex: TOP_Z_INDEX }); } catch { /* sessiz */ }
            }
            specs.push({ ...s, kind: s.type, velaId: x.id });
          }
        } else {
          if (useCursor && s.anchors[0]) await cursor.moveTo(s.anchors[0], bars, { label: dragLabel, duration: 180, signal, tone });
          const x = this._addVela(s.type, { anchors: s.anchors, ...(s.style ? { style: s.style } : {}), ...(s.extra ? { extra: s.extra } : {}) });
          if (x) {
            ids.push(x.id); specs.push({ ...s, kind: s.type, velaId: x.id });
            if (!instant && !useCursor) grows.push(this._growIn(x, s.anchors, { index: growCount++, count: shapes.length, signal }));
          }
        }
      }

      await Promise.all(grows.filter(Boolean));
      if (signal?.aborted) { this.rollbackIds(ids); this.lastReport = { drawn: 0, rendered: 0, verified: false, aborted: true }; return 'Çizim durduruldu.'; }
      for (const l of labels) {
        const x = this._addVela(l.type, { anchors: l.anchors, ...(l.style ? { style: l.style } : {}), ...(l.extra ? { extra: l.extra } : {}) });
        if (x) { ids.push(x.id); specs.push({ ...l, kind: l.type, velaId: x.id }); }
      }
      this.owned[tool] = [...previousIds, ...ids];
      const ver = this.verifyAndPaintFrame(tool, specs, bars, { frameVerifier, projOverride: proj, ownedIds: ids });
      if (!ids.length && !shouldAppend) delete this.owned[tool];
      this.lastReport = { ...ver, zones: emittedZones, summary: text };
      return text;
    } catch (e) {
      this.rollbackIds(ids);
      this.lastReport = { drawn: 0, rendered: 0, verified: false, error: e?.message || String(e) };
      throw e;
    } finally {
      if (instant && cursor) cursor.clear?.();
    }
  }

  /** Vela'nın gösterdiği zaman aralığı (etiketler bunun dışına taşmasın diye). */
  view() {
    try { const v = this.getChart().getVisibleRange(); return v && Number.isFinite(v.from) && Number.isFinite(v.to) && v.to > v.from ? v : null; } catch { return null; }
  }

  /** Grafikte zaten duran etiketlerin fiyatları (yeni etiketler bunların üstüne binmesin diye). */
  blockers() {
    try {
      return this.getChart().drawings.all()
        .filter((x) => x?.type === 'text' || x?.text?.value)
        .map((x) => x?.anchors?.[0]?.price)
        .filter((v) => Number.isFinite(v));
    } catch { return []; }
  }

  level(price, name) {
    // v7.3.0: 1 seviye = 1 Vela nesnesi (hline + kendi native etiketi). Ayrı 'text' nesnesi açılmaz.
    const now = Date.now();
    const x = this._addVela('hline', {
      anchors: [{ time: now, price }],
      style: { lineColor: AMBER, lineWidth: 1.5, lineStyle: 'dashed' },
      ...(name ? { text: velaTextOf(label(name, AMBER, 'right', 'center'), 'end') } : {}),
    });
    if (x) (this.owned.seviye ??= []).push(x.id);
    return x?.id ?? null;
  }

  /**
   * Yapay zekânın tarif ettiği serbest çizim (P0).
   * - Diyagonal şekiller (line, arrow, channel, fib, scenario, path) ve note her zaman mum üstü (zIndex: 10000)
   *   hem Vela hem ekran koordinatlı vektörel tuval katmanında çizilir.
   * - Aynı karede nesne + piksel doğrulaması yapılır; `report.drawn`/`report.rendered` yalnızca gerçekten
   *   boyanmış ve doğrulanmış tuval nesnelerini sayar; `report.verified` boolean olarak döner.
   */
  async sketch(items, points, allBars, step = async () => {}, hooks = {}) {
    // v7.3.0: varsayılan NON-DESTRUCTIVE — önceki çizim silinmez, yeni öğeler eklenir.
    // replace:true verilirse (veya append:false) eski 'ozel' katmanı temizlenir.
    const replace = hooks?.replace === true || hooks?.append === false;
    const toolKey = hooks?.toolKey ?? 'ozel';
    const previousIds = replace ? [] : [...(this.owned[toolKey] ?? [])];
    if (replace) this.remove(toolKey);
    else if (previousIds.length) this.keptPrevious = previousIds.length;
    this.owned[toolKey] = [...previousIds];
    if (hooks?.cursor) hooks.cursor.clear?.();
    const bars = A.cleanTail(allBars).bars;
    const report = {
      processed: 0, skipped: 0, failures: [], drawn: 0, rendered: 0, failed: 0,
      ok: false, verified: false, verification: null, objects: [], ids: [],
      replace, appended: !replace, toolKey,
    };
    this.lastSketch = report;
    if (bars.length < 20) {
      report.failures.push({ index: null, reason: 'bad_bar', field: 'bars' });
      return [];
    }
    const a = Math.max(1e-6, A.atr(bars.slice(-250)));
    const end = bars.at(-1);
    const gap = A.barSpanMs(bars); // Hafta sonu / seans boşluklarında bozulmayan gerçek medyan bar aralığı!
    const view = this.view();
    const proj = hooks?.projector ?? this.projector();
    const at = new Map((points ?? []).map((p) => [String(p.id ?? '').trim().toUpperCase(), p]));
    const P = (id) => (id == null ? null : at.get(String(id).trim().toUpperCase()));
    const ids = [], said = [], specs = [];
    const signal = hooks?.signal ?? null;
    const cursor = hooks?.instant === true ? null : (hooks?.cursor ?? null);

    const put = (type, anchors, style, text, extra = {}) => {
      const x = this._addVela(type, {
        anchors: anchors.map(({ time, price }) => ({ time, price })),
        ...(style ? { style } : {}),
        ...(text ? { text } : {}),
        ...(Object.keys(extra).length ? { extra } : {}),
      });
      if (x) ids.push(x.id);
      return x;
    };

    // Yazı noktadan sağa doğru uzar; son mumlara denk gelirse sola alınır ki kenarda kesilmesin.
    const spot = (k, dy = 0) => {
      const i = bars.findIndex((bar) => bar.time >= k.time);
      const idx = i < 0 ? Math.max(0, bars.length - 12) : Math.max(0, Math.min(i, bars.length - 10));
      return { time: bars[idx].time, price: k.price + dy };
    };

    const jobs = [];
    const grows = [];
    let growCount = 0;
    (Array.isArray(items) ? items : []).slice(0, 12).forEach((it, index) => {
      if (!it || !it.kind) {
        report.skipped++;
        report.failures.push({ index, reason: 'unsupported_kind', field: `items[${index}].kind` });
        return;
      }
      const midOf = () => {
        const pts = [P(it.from), P(it.to), P(it.at), ...(it.points ?? []).map(P)].filter(Boolean);
        return pts.length ? pts.reduce((s, p) => s + p.price, 0) / pts.length : null;
      };
      const c = resolveColor(it, midOf(), end.close);
      const name = String(it.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const [p, q] = [P(it?.from), P(it?.to)].sort((x, y) => (x?.time ?? 0) - (y?.time ?? 0));
      const many = (it?.points ?? []).map(P).filter(Boolean).sort((x, y) => x.time - y.time);
      const targets = [...new Map([p, q, P(it.at), P(it.through), ...many].filter(Boolean).map((x) => [`${x.time}|${x.price}`, x])).values()];
      const job = { targets, spec: null, label: null, said: null, color: c, name, index, tag: it.tag ?? name ?? it.kind, kind: it.kind, labelPosition: it.labelPosition };

      if (it?.kind === 'line' && ((p && q && p.time < q.time) || many.length >= 2)) {
        const [p1, p2] = p && q && p.time < q.time ? [p, q] : [many[0], many.at(-1)];
        if (p1 && p2 && p1.time < p2.time) {
          const now = p1.price + ((p2.price - p1.price) * (end.time - p1.time)) / (p2.time - p1.time);
          const extend = it.extend === true || (it.extend !== false && now > 0 && Math.abs(now / end.close - 1) < 0.25);
          const style = { lineColor: c, lineWidth: 2.4, extendRight: extend };
          if (it.dashed) style.lineStyle = 'dashed';
          job.spec = { type: 'trendline', anchors: [p1, p2], style };
          if (name) job.label = { value: name, color: c, time: spot(p1, -0.5 * a).time, price: p1.price - 0.5 * a, hAlign: 'left', vAlign: 'bottom' };
          if (extend) job.said = () => `${name || 'Çizgi'}: bugün ${tl(now)}`;
          else job.said = () => name || 'Çizgi';
        } else {
          report.skipped++; report.failures.push({ index, kind: 'line', reason: 'bad_bar', field: `items[${index}].from/to` }); return;
        }
      } else if (it?.kind === 'level' && (P(it.at) || many.length >= 1)) {
        const k = P(it.at) ?? many[0];
        if (Math.abs(k.price / end.close - 1) <= 0.5) {
          const style = { lineColor: c, lineWidth: 1.8, lineStyle: it.dashed === false ? 'solid' : 'dashed' };
          job.spec = { type: 'hray', anchors: [k], style };
          if (name) job.label = { value: name, color: c, time: clampViewTime(end.time, view, 'right'), price: k.price, hAlign: 'right', vAlign: k.price > end.close ? 'bottom' : 'top' };
          job.said = () => `${name || 'Seviye'}: ${tl(k.price)}`;
        } else {
          report.skipped++; report.failures.push({ index, kind: 'level', reason: 'out_of_range', field: `items[${index}].at.price` }); return;
        }
      } else if (it?.kind === 'zone' && (many.length || (p && q) || Number.isFinite(Number(it?.low)) || Number.isFinite(Number(it?.high)))) {
        const zpts = many.length >= 1 ? many : [p, q].filter(Boolean);
        // v7.3.0 (P0 #3): bölge sınırları VERİLEN TÜM fiyatlardan türetilir; ikinci fiyat asla atılmaz.
        // (Eskiden her nokta {low:price,high:price} 0-yükseklik kutusuydu, mergeZones[0] ikinci fiyatı atıyor ve
        //  ±0.25*ATR yapay genişletme 335.75–337.25 yerine 335.57–335.93 çiziyordu.)
        const prices = zpts.map((pt) => Number(pt.price)).filter((v) => Number.isFinite(v) && v > 0);
        if (it?.low != null && Number.isFinite(Number(it.low))) prices.push(Number(it.low));
        if (it?.high != null && Number.isFinite(Number(it.high))) prices.push(Number(it.high));
        if (!prices.length) {
          report.skipped++; report.failures.push({ index, kind: 'zone', reason: 'bad_price', field: `items[${index}].points[].price` }); return;
        }
        let low = Math.min(...prices), high = Math.max(...prices);
        const distinct = new Set(prices.map((v) => v.toFixed(4))).size > 1;
        if (high - low > 12 * a) {
          report.skipped++; report.failures.push({ index, kind: 'zone', reason: 'out_of_range', field: `items[${index}].points`, low, high }); return;
        }
        // Genişletme YALNIZCA tek fiyat verildiğinde (anlamlı bir bant yoksa) uygulanır.
        if (!distinct || high - low < 1e-9) { const m = (low + high) / 2; low = m - 0.25 * a; high = m + 0.25 * a; }
        const dupZone = jobs.some((j) => {
          if (j.spec?.type !== 'box') return false;
          const jHi = Math.max(j.spec.anchors[0].price, j.spec.anchors[1].price);
          const jLo = Math.min(j.spec.anchors[0].price, j.spec.anchors[1].price);
          const inter = Math.min(high, jHi) - Math.max(low, jLo);
          return inter > 0 && inter / Math.min(high - low, jHi - jLo) >= 0.85;
        });
        if (dupZone) {
          report.skipped++; report.failures.push({ index, kind: 'zone', reason: 'duplicate', field: `items[${index}].points` }); return;
        }
        const midZ = (low + high) / 2;
        const fixedName = fixZoneLabel(name, midZ, end.close);
        const zoneColor = resolveColor(it, midZ, end.close);
        const zLblTime = bars.at(-Math.min(bars.length - 1, Math.max(8, Math.round(bars.length * 0.14)))).time;
        const rightT = clampFutureTime(end.time, bars, view, 0.88);
        job.color = zoneColor;
        job.name = fixedName;
        job.spec = { type: 'box', anchors: [{ time: zpts[0].time, price: high }, { time: rightT, price: low }], style: { lineColor: zoneColor, lineWidth: 1.5, fillColor: zoneColor + '26' } };
        const sideName = Number.isFinite(end?.close) && midZ < end.close ? 'Destek bölgesi' : 'Direnç bölgesi';
        const mergedLbl = fixedName || `${sideName} ${span({ low, high })}`;
        job.label = { value: mergedLbl, color: zoneColor, time: zLblTime, price: midZ, hAlign: 'center', vAlign: 'center' };
        job.said = () => `${mergedLbl}`;
      } else if (it?.kind === 'arrow' && ([P(it.from), P(it.to), ...many].filter(Boolean).length >= 2)) {
        const pts = [P(it.from), ...many, P(it.to)].filter(Boolean).sort((x, y) => x.time - y.time);
        const p1 = pts[0], p2 = pts.at(-1);
        if (p1 && p2 && (p1.time !== p2.time || p1.price !== p2.price)) {
          // P0: arrow için arrowRight: true ve kalın, net diyagonal çizgi!
          const style = { lineColor: c, lineWidth: 2.6, arrowRight: true };
          if (it.dashed) style.lineStyle = 'dashed';
          job.spec = { type: 'arrow', anchors: [p1, p2], style };
          if (it.probability != null) {
            const k = it.labelPosition === 'start' ? p1 : it.labelPosition === 'end' ? p2 : lerpPt(p1, p2, 0.5);
            const txt = `%${Math.round(it.probability * 100)}`;
            job.label = { value: name ? `${name} ${txt}` : txt, color: c, time: k.time, price: k.price - 0.7 * a, hAlign: 'center', vAlign: 'center' };
            job.said = () => `${name || 'Ok'} ${txt}`;
          } else if (name) {
            const k = it.labelPosition === 'start' ? p1 : it.labelPosition === 'end' ? p2 : lerpPt(p1, p2, 0.5);
            job.label = { value: name, color: c, time: k.time, price: k.price - 0.7 * a, hAlign: 'center', vAlign: 'center' };
            job.said = () => name;
          } else {
            job.said = () => 'Ok';
          }
        } else {
          report.skipped++; report.failures.push({ index, kind: 'arrow', reason: 'bad_bar', field: `items[${index}].points` }); return;
        }
      } else if (it?.kind === 'path' && many.length >= 2) {
        const style = { lineColor: c, lineWidth: 2.4, arrowRight: true };
        if (it.dashed) style.lineStyle = 'dashed';
        job.spec = { type: 'polyline', anchors: many, style };
        if (name) {
          const k = many[Math.floor(many.length / 2)], sp = spot(k, (k.kind === 'low' ? -1 : 1) * 0.8 * a);
          job.label = { value: name, color: c, time: sp.time, price: sp.price, hAlign: 'center', vAlign: 'center' };
        }
        job.said = () => name || 'Yol';
      } else if (it?.kind === 'channel' && p && q && P(it.through)) {
        const r = P(it.through), on = (t) => p.price + ((q.price - p.price) * (t - p.time)) / (q.time - p.time || 1);
        const anchors = [
          { time: p.time, price: p.price },
          { time: q.time, price: q.price },
          { time: (p.time + q.time) / 2, price: (p.price + q.price) / 2 + r.price - on(r.time) },
        ];
        job.spec = { type: 'parallelchannel', anchors, style: { lineColor: c, lineWidth: 1.8, fillColor: c + '22' } };
        if (name) job.label = { value: name, color: c, time: (p.time + q.time) / 2, price: Math.max(p.price, q.price, r.price) + 0.8 * a, hAlign: 'center', vAlign: 'bottom' };
        job.said = () => name || 'Kanal';
      } else if (it?.kind === 'channel') {
        // P2: kanal eksik nokta hatası — net reason + örnek payload!
        report.skipped++;
        report.failures.push({
          index, kind: 'channel', reason: 'needs_from_to_through', field: `items[${index}]`,
          hint: 'Kanal için from, to ve through noktaları (veya 3 elemanlı points dizisi) gerekir.',
          example: { kind: 'channel', from: { bar: Math.max(0, bars.length - 40), price: end.close * 0.98 }, to: { bar: Math.max(1, bars.length - 10), price: end.close * 1.02 }, through: { bar: Math.max(0, bars.length - 25), price: end.close * 1.01 }, label: 'Kanal' },
        });
        return;
      } else if (it?.kind === 'fib' && ((P(it.from) && P(it.to)) || many.length >= 2)) {
        const f1 = P(it.from) ?? many[0], f2 = P(it.to) ?? many.at(-1);
        if (f1.price === f2.price) {
          report.skipped++; report.failures.push({ index, kind: 'fib', reason: 'bad_bar', field: `items[${index}].from/to` }); return;
        }
        const t1 = f1.time === f2.time ? bars[Math.max(0, bars.length - 40)].time : f1.time;
        const t2 = f1.time === f2.time ? clampFutureTime(end.time, bars, view, 0.88) : f2.time;
        job.spec = { type: 'fibretracement', anchors: [{ time: t1, price: f1.price }, { time: t2, price: f2.price }], style: { lineColor: c, lineWidth: 1.4 } };
        if (name) job.label = { value: name, color: c, time: (t1 + t2) / 2, price: Math.max(f1.price, f2.price), hAlign: 'center', vAlign: 'bottom' };
        job.said = () => name || 'Fibonacci';
      } else if (it?.kind === 'note' && (P(it.at) || many.length >= 1 || p)) {
        // v7.3.0: not metni ZORUNLU. Boş not harfi harfine "Not" olarak çizilmez; açık hatayla reddedilir.
        const k = P(it.at) ?? many[0] ?? p;
        if (!name) {
          report.skipped++;
          report.failures.push({ index, kind: 'note', reason: 'missing_label', code: 'missing_label', field: `items[${index}].label`, hint: 'Not için label zorunlu (boş metin anlamsız "Not" yazısı üretiyordu).' });
          return;
        }
        const noteText = name;
        const sp = spot(k, k.kind === 'low' ? -0.6 * a : 1.2 * a);
        job.color = c;
        job.name = noteText;
        job.spec = { type: 'note', anchors: [{ time: k.time, price: k.price }], style: { lineColor: c, lineWidth: 1.5 } };
        job.label = { value: noteText, color: c, time: sp.time, price: sp.price, hAlign: 'center', vAlign: 'center', allowHide: false };
        job.said = () => noteText;
      } else if (it?.kind === 'scenario' && (P(it.to) || P(it.at) || many.length >= 1)) {
        // P0: scenario id==='SON' reddini kaldır; hedefi görünür sağ aralıkta çiz ve arrowRight:true ver!
        const k = P(it.to) ?? P(it.at) ?? many.at(-1);
        if (!(k.price > 0) || Math.abs(k.price / end.close - 1) > 0.5) {
          report.skipped++; report.failures.push({ index, kind: 'scenario', reason: 'out_of_range', field: `items[${index}].to.price` }); return;
        }
        const targetTime = clampFutureTime(end.time, bars, view, 0.88);
        const style = { lineColor: c, lineWidth: 2.6, lineStyle: 'dashed', arrowRight: true };
        job.spec = { type: 'arrow', anchors: [{ time: end.time, price: end.close }, { time: targetTime, price: k.price }], style };
        const pctTxt = `%${Math.abs((k.price / end.close - 1) * 100).toFixed(1)}`;
        job.label = { value: name || `Senaryo ${pctTxt}`, color: c, time: targetTime, price: k.price - (k.price >= end.close ? 0.6 * a : -0.6 * a), hAlign: 'center', vAlign: 'center' };
        job.said = () => `${name || 'Olası yol'}: ${tl(k.price)}`;
      } else if (it?.kind === 'measure') {
        const mpts = [p, q].filter(Boolean).length === 2 ? [p, q] : [many[0], many.at(-1)].filter(Boolean);
        const [m1, m2] = mpts;
        if (m1 && m2 && m1.time < m2.time && m1.price > 0 && m2.price > 0) {
          const style = { lineColor: c, lineWidth: 2, extendRight: false };
          if (it.dashed !== false) style.lineStyle = 'dashed';
          job.spec = { type: 'trendline', anchors: [m1, m2], style };
          const pctM = (m2.price / m1.price - 1) * 100;
          const i1 = bars.findIndex((b) => b.time >= m1.time);
          const i2 = bars.findIndex((b) => b.time >= m2.time);
          const barsBetween = i1 >= 0 && i2 >= 0 ? Math.abs(i2 - i1) : Math.max(0, Math.round(Math.abs(m2.time - m1.time) / (gap || 1)));
          const autoLbl = `%${pctM >= 0 ? '+' : ''}${pctM.toFixed(1)} · ${barsBetween} bar`;
          job.label = { value: name ? `${name} · ${autoLbl}` : autoLbl, color: c, time: (m1.time + m2.time) / 2, price: (m1.price + m2.price) / 2 + (m2.price >= m1.price ? 0.5 * a : -0.5 * a), hAlign: 'center', vAlign: 'center' };
          job.said = () => `${name || 'Ölçüm'}: ${autoLbl} (${tl(m1.price)} → ${tl(m2.price)})`;
        } else {
          report.skipped++; report.failures.push({ index, kind: 'measure', reason: 'bad_bar', field: `items[${index}].from/to` }); return;
        }
      } else if (it?.kind === 'highlight') {
        const hpts = [p, q].filter(Boolean).length === 2 ? [p, q] : [many[0], many.at(-1)].filter(Boolean);
        const [h1, h2] = hpts;
        if (h1 && h2 && h1.time !== h2.time) {
          const rng = viewPrices(bars, view);
          const hiP = Number.isFinite(rng?.max) ? rng.max : Math.max(h1.price, h2.price);
          const loP = Number.isFinite(rng?.min) ? rng.min : Math.min(h1.price, h2.price);
          job.spec = { type: 'box', anchors: [{ time: h1.time, price: hiP }, { time: h2.time, price: loP }], style: { lineColor: c, lineWidth: 1.2, fillColor: c + '1F' } };
          if (name) job.label = { value: name, color: c, time: h1.time, price: hiP, hAlign: 'left', vAlign: 'top' };
          job.said = () => name || 'Aralık vurgulandı';
        } else {
          report.skipped++; report.failures.push({ index, kind: 'highlight', reason: 'bad_bar', field: `items[${index}].from/to` }); return;
        }
      } else {
        report.skipped++;
        report.failures.push({ index, kind: it.kind, reason: 'bad_bar', field: `items[${index}].points` });
        return;
      }
      report.processed++;
      jobs.push(job);
    });

    // Aşama 2 (v7.3.0): ayrı etiket nesnesi YOK. Etiket, çizimin kendi Vela `text` alanına yazılır;
    // konumu Vela native `place`/`side` + `keepLabelInside()` belirler (pan/zoom'da birlikte hareket eder).
    const li = jobs.filter((j) => j.label);
    const pRange = viewPrices(bars, view);
    li.forEach((j) => { if (j.label.hAlign !== 'right') j.label.time = clampViewTime(j.label.time, view, j.label.hAlign, j.label.price, pRange); });

    // Aşama 3: her öğe TEK Vela nesnesi (geometri + native etiket) olarak çizilir ve aynı karede doğrulanır!
    if (cursor && jobs.length) {
      await cursor.scan(jobs.flatMap((j) => j.targets.slice(0, 1)), bars, { label: `${jobs.length} çizim`, signal, perMs: 85 });
    }
    for (let idx = 0; idx < jobs.length; idx++) {
      if (signal?.aborted) {
        this.rollbackIds(ids);
        report.aborted = true; report.drawn = 0; report.rendered = 0; report.verified = false; report.ok = false;
        return [];
      }
      const j = jobs[idx];
      hooks?.onProgress?.({ stage: 'draw', done: idx + 1, total: jobs.length, label: j.name || '' });
      let ok = true;

      if (j.spec) {
        const { type, anchors, style } = j.spec;
        // 1 öğe = 1 nesne: etiket nesnenin `text` alanında taşınır (ayrı 'text' nesnesi açılmaz).
        const nativeText = j.label ? velaTextOf(j.label, j.labelPosition) : null;
        const specText = j.label ? { ...j.label, value: j.label.value } : null;
        if (cursor && (type === 'box' || type === 'trendline' || type === 'fibretracement' || type === 'arrow') && anchors.length >= 2) {
          const [p1, p2] = anchors;
          const x = put(type, [p1, p1], style, nativeText);
          ok = !!x;
          if (x) {
            await cursor.dragShape(p1, p2, bars, {
              label: j.name || `Çizim ${idx + 1}`, duration: type === 'box' ? 260 : 240, signal,
              onProgress: (k) => {
                if (signal?.aborted) return;
                try { this.getChart().drawings.update(x.id, { anchors: [p1, lerpPt(p1, p2, k)] }); } catch { /* sessiz */ }
              },
            });
            if (!signal?.aborted) {
              try { this.getChart().drawings.update(x.id, { anchors: [p1, p2], zIndex: TOP_Z_INDEX, style }); } catch { /* sessiz */ }
            }
            specs.push({ type, anchors: [p1, p2], style: style ?? {}, text: specText, extra: { labelPosition: j.labelPosition }, velaId: x.id, kind: j.kind });
          }
        } else if (cursor && type === 'parallelchannel' && anchors.length >= 3) {
          const [p1, p2, p3] = anchors;
          const x = put(type, [p1, p1, p1], style, nativeText);
          ok = !!x;
          if (x) {
            await cursor.dragShape(p1, p2, bars, {
              label: j.name || 'Kanal', duration: 240, signal,
              onProgress: (k) => {
                if (signal?.aborted) return;
                const q = lerpPt(p1, p2, k);
                try { this.getChart().drawings.update(x.id, { anchors: [p1, q, q] }); } catch { /* sessiz */ }
              },
            });
            if (!signal?.aborted) {
              await cursor.moveTo(p3, bars, {
                label: 'Kanal genişliği', duration: 200, signal, dragging: true,
                onFrame: (k) => {
                  if (signal?.aborted) return;
                  try { this.getChart().drawings.update(x.id, { anchors: [p1, p2, lerpPt(p2, p3, k)] }); } catch { /* sessiz */ }
                },
              });
              try { this.getChart().drawings.update(x.id, { anchors: [p1, p2, p3], zIndex: TOP_Z_INDEX, style }); } catch { /* sessiz */ }
            }
            specs.push({ type, anchors: [p1, p2, p3], style: style ?? {}, text: specText, extra: { labelPosition: j.labelPosition }, velaId: x.id, kind: j.kind });
          }
        } else {
          if (j.targets.length && hooks?.beforeItem) await hooks.beforeItem(j.targets);
          else if (cursor && anchors[0]) await cursor.moveTo(anchors[0], bars, { label: j.name || `Çizim ${idx + 1}`, duration: 160, signal });
          const x = put(type, anchors, style, nativeText);
          ok = !!x;
          if (x && hooks?.instant !== true && !cursor && type !== 'text') grows.push(this._growIn(x, anchors, { index: growCount++, count: jobs.length, signal }));
          if (x) specs.push({ type, anchors, style: style ?? {}, text: specText, extra: { labelPosition: j.labelPosition }, velaId: x.id, kind: j.kind });
        }
      }
      if (signal?.aborted) {
        this.rollbackIds(ids);
        report.aborted = true; report.drawn = 0; report.rendered = 0; report.verified = false; report.ok = false;
        return [];
      }
      if (ok) {
        if (j.said) said.push(j.said());
        await step();
      } else {
        report.skipped++;
        report.failures.push({ index: j.index, kind: j.spec?.type, reason: 'render_failed', field: `items[${j.index}]` });
      }
    }

    await Promise.all(grows.filter(Boolean));
    // P0: Aynı karede ekran koordinatına çevir, EKRAN DIŞI doğrulama tuvaline boya ve piksel/nesne doğrula!
    this.owned[toolKey] = [...previousIds, ...ids];
    const ver = this.verifyAndPaintFrame(toolKey, specs, bars, {
      frameVerifier: hooks?.frameVerifier ?? null,
      projOverride: proj,
      ownedIds: ids,
    });
    report.ok = Boolean(ver.ok);
    report.drawn = ver.drawn;
    report.rendered = ver.rendered;
    report.failed = ver.failed ?? Math.max(0, specs.length - ver.drawn);
    report.verified = ver.verified;
    report.verification = ver.verification;
    report.objects = ver.objects;
    report.ids = [...ids];
    // Ekran dışına kalan veya doğrulanamayan nesneler artık `ok`u düşürmez; ayrı raporlanır.
    for (const obj of ver.objects) {
      if (!obj.verified) {
        report.failures.push({ index: null, kind: obj.kind, reason: 'not_visible_in_viewport', field: 'viewport', id: obj.id });
      }
    }
    report.skipped = Math.max(report.skipped, (items ?? []).length - report.processed);
    if (!ids.length && replace) delete this.owned[toolKey];
    if (replace) this.lastReplaceCount = report.drawn;
    return said;
  }

  /** v7.3.0 — Tek öğe silme (yıkıcı olmayan çizim yaşam döngüsü). */
  deleteByIds(ids) {
    const list = (Array.isArray(ids) ? ids : [ids]).map((x) => String(x ?? '').trim()).filter(Boolean);
    if (!list.length) return { ok: true, deleted: [], missing: [], deletedCount: 0 };
    const live = new Set(this.getChart().drawings.all().map((d) => d.id));
    const gone = list.filter((id) => live.has(id));
    if (gone.length) {
      try { this.getChart().drawings.removeMany(gone); } catch { try { for (const id of gone) this.getChart().drawings.remove(id); } catch { /* sessiz */ } }
    }
    const set = new Set(list);
    this.vectorObjects = this.vectorObjects.filter((o) => !set.has(o.velaId) && !set.has(o.id));
    for (const k of Object.keys(this.owned)) {
      this.owned[k] = this.owned[k].filter((id) => !set.has(id));
      if (!this.owned[k].length) delete this.owned[k];
    }
    const missing = list.filter((id) => !live.has(id));
    return { ok: true, deleted: gone, missing, deletedCount: gone.length };
  }

  /** v7.3.0 — Bizim çizdiğimiz (sahiplenilen) nesnelerin canlı listesi. */
  listOwned() {
    let live = new Set();
    try { live = new Set(this.getChart().drawings.all().map((d) => d.id)); } catch { /* sessiz */ }
    const out = [];
    for (const [tool, ids] of Object.entries(this.owned)) {
      for (const id of ids) if (live.has(id)) out.push({ id, tool });
    }
    return { drawings: out, count: out.length, tools: [...new Set(out.map((x) => x.tool))] };
  }

  /** v7.3.0 — Son çizim işlemini geri al (Vela history). */
  undo() {
    try {
      const d = this.getChart().drawings;
      if (typeof d.undo === 'function') {
        const result = d.undo();
        if (result === false || result?.ok === false) {
          return {
            ok: false, undo: false,
            error: result?.error || 'Vela geri alma işlemini tamamlayamadı.',
            ...(result?.code ? { code: result.code } : {}),
          };
        }
        return { ...(result && typeof result === 'object' ? result : {}), ok: true, undo: true };
      }
      return { ok: false, undo: false, error: 'undo desteklenmiyor' };
    } catch (e) { return { ok: false, undo: false, error: e?.message || String(e) }; }
  }

  clear() {
    try { this.getChart().drawings.clear(); } catch { /* yoksay */ }
    this._clearVectorCanvas();
    for (const k of Object.keys(this.owned)) delete this.owned[k];
  }
}
