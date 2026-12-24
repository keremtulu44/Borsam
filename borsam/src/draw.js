// Analiz sonuçlarını Vela'nın kendi çizim araçlarıyla grafiğe koyar.
// Her çizim sıradan bir Vela çizimidir: elle taşınır, silinir, rengi değişir.
import * as A from './analysis.js';

// E3: hex (#rrggbb / #rgb) veya semantik renk; verilmezse fiyata göre otomatik.
export function resolveColor(spec, midPrice, price) {
  const SEMANTIC = { bull: UP, bear: DOWN, neutral: BLUE };
  const raw = typeof spec === 'string' ? spec : (spec?.color ?? spec?.semantic ?? spec?.tone);
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'bull' || s === 'long' || s === 'up') return SEMANTIC.bull;
  if (s === 'bear' || s === 'short' || s === 'down') return SEMANTIC.bear;
  if (s === 'neutral' || s === 'warn' || s === 'amber') return s === 'neutral' ? SEMANTIC.neutral : AMBER;
  if (/^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(s)) return s;
  if (Number.isFinite(midPrice) && Number.isFinite(price)) {
    return midPrice > price * 1.005 ? DOWN : midPrice < price * 0.995 ? UP : BLUE;
  }
  return BLUE;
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

// Ayrık semantik renk paleti — farklı çizim aileleri üst üste gelince karışmaz.
const UP = '#10b981', DOWN = '#f43f5e';       // Destek / Direnç / Yapı
const OB_UP = '#06b6d4', OB_DOWN = '#f97316'; // Order Block (camgöbeği / turuncu)
const FVG_UP = '#818cf8', FVG_DOWN = '#c084fc'; // FVG boşlukları (indigo / mor)
const TREND_C = '#38bdf8', CH_C = '#94a3b8';  // Trend (gök mavisi) / Kanal (arduvaz)
const PAT_C = '#a78bfa';                      // Formasyon (menekşe)
const AMBER = '#eab308';                      // Likidite / Seviye (altın)
const BLUE = TREND_C;
const tl = (v) => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const span = ({ low, high }) => (tl(low) === tl(high) ? tl(low) : `${tl(low)} – ${tl(high)}`);
const label = (value, color, hAlign = 'left', vAlign = 'center') => ({ value, color, size: 'small', hAlign, vAlign, bold: true });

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
    dir: e.dir ?? 0, // -1 yukarı it (tepe), +1 aşağı it (dip)
    hidden: false,
  }));
  // Soldan sağa, aynı X yakınlığındakilerde çarpışma kontrolü
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    for (let attempt = 0; attempt < 5; attempt++) {
      const hit = items.find((other, j) => j < i && !other.hidden && Math.abs(other.x - cur.x) < gapX && Math.abs(other.y - cur.y) < gapY);
      if (!hit) break;
      const push = cur.dir < 0 ? -gapY : cur.dir > 0 ? gapY : (cur.origY <= hit.y ? -gapY : gapY);
      cur.y += push;
    }
    if (Math.abs(cur.y - cur.origY) > maxShiftY) cur.hidden = true;
  }
  return items.sort((a, b) => a.i - b.i).map(({ y, hidden }) => ({ y, hidden }));
}

/** Etiket zamanını görünür aralığın içine sıkıştırır; sola dayalı yazı sağ kenara da taşmaz. */
const clampViewTime = (time, view, hAlign = 'left', price = null, pRange = null) => {
  if (!view || !Number.isFinite(view.from) || !Number.isFinite(view.to) || view.to <= view.from || (time > 1e11) !== (view.to > 1e11)) return time;
  const span = view.to - view.from;
  let loFrac = hAlign === 'center' ? 0.12 : 0.04;
  // Grafiğin sol üstündeki lejant rozetinin altına denk gelen etiketi sağa al.
  if (pRange && price != null && hAlign !== 'right' && price > pRange.max - (pRange.max - pRange.min) * 0.1) loFrac = Math.max(loFrac, 0.18);
  const lo = view.from + span * loFrac;
  const hi = view.from + span * (hAlign === 'center' ? 0.9 : hAlign === 'right' ? 1 : 0.58);
  return Math.min(hi, Math.max(lo, time));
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

/**
 * Etiket çakışmasını çözen dizilim: etiketleri fiyat ekseninde sıralar, aralarına en az
 * `gapPx` bırakacak şekilde iter (önce aşağı, sonra yukarı gevşetir). Aslından `maxShiftPx`
 * kadar pikselden fazla kayan etiket `hidden` işaretlenir (çağıran yazıyı çizmez, şekil kalır).
 * `blockers`: grafikte zaten duran etiket fiyatları, sabit kabul edilir. Girdi sırası korunur.
 */
export function declutter(ents, range, { gapPx = 30, heightPx = 420, maxShiftPx = 95, blockers = [] } = {}) {
  const gap = (range * gapPx) / heightPx, maxShift = (range * maxShiftPx) / heightPx;
  const items = ents.map((e, i) => ({ i, orig: e.price, price: e.price, fixed: false }));
  for (const b of blockers) if (Number.isFinite(b)) items.push({ i: -1, orig: b, price: b, fixed: true });
  items.sort((x, y) => y.price - x.price);
  const fwd = () => { for (let k = 1; k < items.length; k++) if (!items[k].fixed && items[k].price > items[k - 1].price - gap) items[k].price = items[k - 1].price - gap; };
  fwd();
  // Sabit etiketlerin (blocker) hemen altı/üstünde kalanları kendi tarafında aralığın dışına it.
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
  return ents.map((e, i) => { const it = items.find((x) => x.i === i); return { price: it.price, hidden: Math.abs(it.price - it.orig) > maxShift }; });
}

const TOOLS = {
  destek: {
    title: 'Destek ve direnç', hint: 'Fiyatın birden çok kez döndüğü bölgeler',
    run(bars, add, blockers = [], view = null, proj = null, opts = {}) {
      // B1: tek zone motoru (bulut get_full_analysis ile birebir aynı bölgeler), E1 filtreleri.
      const z = A.zoneSet(bars, opts).zones;
      if (!z.length) return 'Belirgin bir destek veya direnç bölgesi bulamadım.';
      const placed = declutter(z.map((x) => ({ price: x.side === 'support' ? x.low : x.high })), viewRange(bars), { blockers, heightPx: proj?.height || 480 });
      const labelTime = bars.at(-Math.min(bars.length - 1, Math.max(8, Math.round(bars.length * 0.14)))).time;
      z.forEach((x, i) => {
        const c = (opts?.color || opts?.semantic) ? resolveColor(opts, (x.high + x.low) / 2, bars.at(-1).close) : (x.side === 'support' ? UP : DOWN);
        const name = x.side === 'support' ? 'D' : 'R';
        add('box', [{ time: x.from, price: x.high }, { time: x.to, price: x.low }],
          { lineColor: c, lineWidth: 1, fillColor: c + '20' }, { tag: name, zone: x });
        // Etiketi sağ eksene çarpmadan kutunun sağ-iç bölgesine temiz yerleştir (asla kırpılmaz)
        const midT = x.from + (x.to - x.from) * 0.72;
        if (!placed[i].hidden) add('text', [{ time: Math.min(midT, labelTime), price: placed[i].price }], {}, {
          text: label(`${name} · ${x.touches}×`, c, 'center', x.side === 'support' ? 'top' : 'bottom'),
        });
      });
      return z.map((x) => `${x.side === 'support' ? 'Destek' : 'Direnç'} ${span(x)} (${x.touches} temas)`).join('\n');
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
          lineColor: weak ? c + '88' : c,
          lineWidth: weak ? 1 : 2,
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
    run(bars, add) {
      const c = A.channel(bars);
      if (!c) return 'Düzgün bir kanal bulamadım.';
      add('parallelchannel', [c.a, c.b, { time: (c.a.time + c.b.time) / 2, price: (c.a.price + c.b.price) / 2 + c.offset }], { lineColor: CH_C, lineWidth: 1, fillColor: CH_C + '14' });
      return `${c.slope > 0 ? 'Yükselen' : 'Alçalan'} kanal. Alt sınır ${tl(c.lower)}, üst sınır ${tl(c.upper)}.`;
    },
  },
  fibonacci: {
    title: 'Fibonacci', hint: 'Son büyük hareketin geri çekilme oranları',
    run(bars, add) {
      const f = A.fibonacci(bars);
      if (!f) return 'Ölçülecek belirgin bir hareket bulamadım.';
      add('fibretracement', [f.start, f.end], { lineWidth: 1 });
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
      // Gerçek 2B piksel koordinatı varsa X+Y çarpışma testi uygula; etiket mumdan ASLA yatay kaymaz!
      const hasProj = typeof proj?.xOf === 'function' && typeof proj?.yOf === 'function' && typeof proj?.pxToPoint === 'function';
      if (hasProj) {
        const ents = pts.map((x) => {
          const baseP = x.price + (x.kind === 'high' ? 1 : -1) * padPrice;
          const sx = proj.xOf(x.time);
          const sy = proj.yOf(baseP, 'price');
          return { x: Number.isFinite(sx) ? sx : 0, y: Number.isFinite(sy) ? sy : 0, dir: x.kind === 'high' ? -1 : 1, valid: Number.isFinite(sx) && Number.isFinite(sy) };
        });
        const placed = declutter2D(ents, { gapX: 34, gapY: 18, maxShiftY: 54 });
        pts.forEach((p, i) => {
          if (!ents[i].valid || placed[i].hidden) return;
          // Vela projektörü paneId verilmezse price: 0 döndürür; etiketler grafik dışına kaçar.
          const converted = proj.pxToPoint(ents[i].x, placed[i].y, 'price');
          const fallback = p.price + (p.kind === 'high' ? 1 : -1) * padPrice;
          const price = Number.isFinite(converted?.price) && converted.price > 0 ? converted.price : fallback;
          add('text', [{ time: p.time, price }], {}, { text: label(p.label, p.label[0] === 'Y' ? UP : DOWN, 'center', p.kind === 'high' ? 'bottom' : 'top') });
        });
      } else {
        const placed = declutter(pts.map((x) => ({ price: x.price + (x.kind === 'high' ? 1 : -1) * padPrice })), rng, { heightPx: pxH, gapPx: 22, maxShiftPx: 64 });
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
        if (x.path) add('polyline', x.path, { lineColor: c, lineWidth: 2 });
        x.lines.forEach(([p, q], i) => {
          add('trendline', [p, q], { lineColor: c, lineWidth: x.path ? 1 : 2, lineStyle: x.path ? 'dashed' : 'solid' });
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
    run(bars, add) {
      const g = A.fairValueGaps(bars, { max: 4 });
      if (!g.length) return 'Yakında doldurulmamış fiyat boşluğu yok.';
      for (const x of g) {
        const c = x.up ? FVG_UP : FVG_DOWN;
        add('fairvaluegap', [{ time: x.time, price: x.at }], { lineColor: c, fillColor: c + '1a' });
      }
      return g.map((x) => `${x.up ? 'Yükseliş' : 'Düşüş'} boşluğu ${span(x)}`).join('\n');
    },
  },
  orderblock: {
    title: 'Order block', hint: 'Yapıyı kıran hareketten önceki son ters mum',
    run(bars, add) {
      const o = A.orderBlocks(bars, { perSide: 2 });
      if (!o.length) return 'Geçerliliğini koruyan bir order block bulamadım.';
      for (const x of o) {
        const c = x.up ? OB_UP : OB_DOWN;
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
      for (const x of l) add('liquidity', [{ time: x.time, price: x.price }], { lineColor: AMBER });
      return l.map((x) => `${x.kind === 'high' ? 'Tepe' : 'Dip'} ${tl(x.price)}`).join('\n');
    },
  },
  plan: {
    title: 'Örnek işlem senaryosu', hint: 'Giriş, stop ve hedef kutusu',
    run(bars, add) {
      const p = A.tradePlan(bars);
      if (!p.ok) return p.reason;
      const t = bars.at(-1).time, step = t - bars.at(-2).time, end = t + Math.max(step, 60_000) * 20;
      add('position', [{ time: t, price: p.entry }, { time: end, price: p.stop }, { time: end, price: p.target }]);
      return `Giriş ${tl(p.entry)}, stop ${tl(p.stop)} (${p.stopFrom}), hedef ${tl(p.target)} (${p.targetFrom}). Olası kazanç riskin ${p.rr.toFixed(1).replace('.', ',')} katı.\nBu bir örnektir, alım önerisi değildir.`;
    },
  },
  clean: {
    title: 'Temiz görünüm', hint: 'Destek + boşluk + order block + Fibonacci birlikte',
    run(bars, add, blockers = [], view = null, proj = null, opts = {}) {
      // E1: exclude ile alt katmanlar atlanabilir (ör. ["fibonacci"]).
      const excluded = new Set((Array.isArray(opts?.exclude) ? opts.exclude : []).map((x) => String(x).toLowerCase()));
      return ['destek', 'bosluk', 'orderblock', 'fibonacci']
        .filter((k) => !excluded.has(k))
        .map((k) => `${toolTitle(k)}: ${TOOLS[k].run(bars, add, blockers, view, proj, opts)}`)
        .join('\n');
    },
  },
};

export const tools = Object.entries(TOOLS).map(([id, t]) => ({ id, title: t.title, hint: t.hint }));
export const isTool = (id) => Object.hasOwn(TOOLS, id);
export const toolTitle = (id) => TOOLS[id]?.title ?? (id === 'ozel' ? 'Hisseye özel çizim' : 'Seviye');

/** E2: trend çizgisi kanal sınırıyla aynıysa çift çizme. */
function duplicateOfChannel(p, channels) {
  if (p?.type !== 'trendline' || p.anchors?.length < 2) return false;
  const [a, b] = p.anchors;
  const span = Math.max(60_000, Math.abs(b.time - a.time));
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
      return Math.abs(a.time - p1.time) <= span * 0.2 && Math.abs(b.time - p2.time) <= span * 0.2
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
 * Dışarıdan (MCP / API) gelen serbest çizim yükünü AutoDraw.sketch() biçimine normalize eder.
 * Koordinatlar ayrı `points` dizisinde veya item içinde (from/to/at/through/points) gelebilir;
 * `bar` indeksi, epoch ms, ISO tarih veya nokta kimliği (P1 vb.) kabul edilir.
 */
export function normalizeSketch(items, rawPoints = [], bars = [], opts = {}) {
  const at = new Map();
  let seq = 0;
  const n = bars.length;
  const offset = Number.isFinite(Number(opts.barsBack)) ? -Number(opts.barsBack)
    : Number.isFinite(Number(opts.barsForward)) ? Number(opts.barsForward) : null;
  const fail = [];
  const barTime = (v, field = 'points') => {
    if (v == null) return null;
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
    const num = Number(v);
    if (!Number.isFinite(num)) { fail.push({ field, reason: 'bad_bar' }); return null; }
    if (num > 1e11) return num; // epoch ms
    const idx = offset != null ? n - 1 + offset + num : num; // E4: mutlak veya son bardan göreli
    if (!Number.isInteger(idx) || idx < 0 || idx >= n) { fail.push({ field, reason: 'out_of_range' }); return null; }
    return bars[Math.round(idx)].time;
  };
  const put = (p, field = 'points') => {
    if (!p || typeof p !== 'object') return null;
    const id = String(p.id ?? p.bar_id ?? '').trim().toUpperCase() || `P${++seq}`;
    const existing = at.get(id);
    const time = barTime(p.time ?? p.bar ?? p.t ?? p.index, field) ?? existing?.time;
    const price = Number(p.price ?? p.y ?? p.level);
    if (!Number.isFinite(time) || !Number.isFinite(price)) return existing?.id ?? null;
    at.set(id, { id, time, price, kind: p.kind ?? p.purpose ?? null });
    return id;
  };
  for (const p of (Array.isArray(rawPoints) ? rawPoints : [])) put(p, 'points');

  const ref = (v, field) => {
    if (v == null) return null;
    if (typeof v === 'string') {
      const id = v.trim().toUpperCase();
      return at.has(id) ? id : null;
    }
    if (typeof v === 'object') return put(v, field);
    return null;
  };
  const KIND = {
    line: 'line', trend: 'line', level: 'level', hline: 'level', hray: 'level',
    zone: 'zone', box: 'zone', rect: 'zone', arrow: 'arrow',
    path: 'path', polyline: 'path', channel: 'channel', fib: 'fib', fibonacci: 'fib',
    note: 'note', text: 'note', scenario: 'scenario',
  };
  const TONE = { up: 'up', down: 'down', warn: 'warn', amber: 'warn', long: 'up', short: 'down' };
  const out = [], skipped = [];
  (Array.isArray(items) ? items : []).slice(0, 9).forEach((it, index) => {
    if (!it || typeof it !== 'object') { skipped.push({ index, reason: 'unsupported_kind', field: `items[${index}]` }); return; }
    const startFails = fail.length;
    const ownPoints = (Array.isArray(it.points) ? it.points : []).map((p, pi) => (typeof p === 'object' ? put(p, `items[${index}].points[${pi}].bar`) : ref(p, `items[${index}].points[${pi}]`))).filter(Boolean);
    const kind = KIND[String(it.kind ?? '').toLowerCase()] ?? null;
    const item = {
      index,
      kind,
      from: ref(it.from, `items[${index}].from`),
      to: ref(it.to, `items[${index}].to`),
      at: ref(it.at ?? it.price_level, `items[${index}].at`),
      through: ref(it.through, `items[${index}].through`),
      points: ownPoints,
      label: String(it.label ?? it.name ?? it.text ?? '').trim().slice(0, 40),
      tone: TONE[String(it.tone ?? '').toLowerCase()] ?? null,
      color: it.color ?? it.semantic ?? null,
      semantic: it.semantic ?? null,
      dashed: Boolean(it.dashed),
      labelPosition: ['start', 'mid', 'end'].includes(it.labelPosition) ? it.labelPosition : null,
      probability: Number.isFinite(Number(it.probability)) ? Math.max(0, Math.min(1, Number(it.probability))) : null,
      extend: it.extend,
    };
    // A1: items.points[] tek başına verildiğinde from/to/at türet; line/level/arrow sessizce atlanmasın.
    if (item.points.length >= 2) {
      if (!item.from) item.from = item.points[0];
      if (!item.to) item.to = item.points.at(-1);
    }
    if (item.points.length === 1 && !item.at) item.at = item.points[0];
    if (!kind) { skipped.push({ index, kind: it.kind ?? null, reason: 'unsupported_kind', field: `items[${index}].kind` }); return; }
    if (!item.points.length && !item.from && !item.to && !item.at && !item.through) {
      const f = fail.slice(startFails).at(-1);
      skipped.push({ index, kind, reason: f?.reason ?? 'bad_bar', field: f?.field ?? `items[${index}].points` });
      return;
    }
    if (item.kind === 'arrow') {
      const [p1, p2] = item.points.length >= 2 ? [at.get(item.points[0]), at.get(item.points[1])] : [at.get(item.from), at.get(item.to)];
      if (!p1 || !p2 || p1.time === p2.time) { skipped.push({ index, kind, reason: 'bad_bar', field: `items[${index}].points` }); return; }
      item.from = p1.id; item.to = p2.id;
      item.points = [p1.id, p2.id];
    }
    out.push(item);
  });
  return { items: out, points: [...at.values()], skipped, failures: fail };
}

const lerpPt = (a, b, k) => ({ time: a.time + (b.time - a.time) * k, price: a.price + (b.price - a.price) * k });

/** Hangi çizimlerin bizden geldiğini tutar; aynı araç yeniden çalışınca eskisini kaldırır. */
export class AutoDraw {
  constructor(getChart, store = {}) { this.getChart = getChart; this.owned = store; }

  active() {
    const live = new Set(this.getChart().drawings.all().map((d) => d.id));
    return Object.keys(this.owned).filter((k) => this.owned[k].some((id) => live.has(id)));
  }

  remove(tool) {
    const ids = this.owned[tool] ?? [], live = new Set(this.getChart().drawings.all().map((d) => d.id));
    delete this.owned[tool];
    const gone = ids.filter((id) => live.has(id));
    if (gone.length) this.getChart().drawings.removeMany(gone);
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
    for (const k of Object.keys(this.owned)) {
      this.owned[k] = this.owned[k].filter((id) => !rm.has(id));
      if (!this.owned[k].length) delete this.owned[k];
    }
  }

  /** Vela'nın gerçek piksel koordinat projektörü (yoksa null). */
  projector() {
    try { return this.getChart()?.renderer?.renderer?.drawingProjector?.() ?? null; } catch { return null; }
  }

  run(tool, allBars, { clipToViewport = true, options = {} } = {}) {
    this.remove(tool);
    const d = this.getChart().drawings, ids = [];
    const bars = A.cleanTail(allBars).bars;
    if (bars.length < 20) return 'Analiz için yeterli mum yok. Daha uzun geçmişi olan bir zaman dilimi seç.';
    const view = this.view();
    const plan = [];
    const text = TOOLS[tool].run(bars, (type, anchors, style, extra = {}) => {
      plan.push({ type, anchors: anchors.map((p) => ({ ...p })), style, extra });
    }, this.blockers(), view, this.projector(), options);
    for (const p of dedupePlan(plan, d.all())) {
      const safeAnchors = clipToViewport ? clipPlan([{ anchors: p.anchors }], bars, view)[0].anchors : p.anchors;
      const x = d.add(p.type, { anchors: safeAnchors, ...(p.style ? { style: p.style } : {}), ...p.extra });
      if (x) ids.push(x.id);
    }
    if (ids.length) this.owned[tool] = ids;
    return text;
  }

  /**
   * Önce tespit eder, sonra imleci gerçek piksel koordinatlarında şekil üstünde sürükleyerek
   * (sol-üst → sağ-alt kutu, P1 → P2 trend) canlı olarak çizer. İptal edilirse yarım çizimleri geri alır.
   */
  async runAnimated(tool, allBars, cursor = null, { signal = null, onProgress = null, clipToViewport = true, options = {} } = {}) {
    this.remove(tool);
    const bars = A.cleanTail(allBars).bars;
    if (bars.length < 20) return 'Analiz için yeterli mum yok. Daha uzun geçmişi olan bir zaman dilimi seç.';
    const view = this.view();
    const plan = [];
    const text = TOOLS[tool].run(bars, (type, anchors, style, extra = {}) => {
      plan.push({ type, anchors: anchors.map((p) => ({ ...p })), style, extra });
    }, this.blockers(), view, this.projector(), options);
    if (!plan.length) return text;
    const drawings = clipToViewport ? clipPlan(dedupePlan(plan, this.getChart().drawings.all()), bars, view) : dedupePlan(plan, this.getChart().drawings.all());

    const shapes = drawings.filter((p) => p.type !== 'text');
    const labels = drawings.filter((p) => p.type === 'text');
    const ids = [];
    const d = () => this.getChart().drawings;

    try {
      // 1) Tespit taraması (gerçek koordinatlarda hızlı ön geçiş)
      if (cursor && shapes.length) {
        const scanPts = shapes.map((s) => s.anchors[0]).filter(Boolean);
        onProgress?.({ stage: 'scan', done: 0, total: shapes.length });
        await cursor.scan(scanPts, bars, { label: `${toolTitle(tool)} tespit edildi`, signal, perMs: 95 });
      }

      // 2) Şekilleri canlı sürükleyerek çiz
      for (let i = 0; i < shapes.length; i++) {
        if (signal?.aborted) { this.rollbackIds(ids); return 'Çizim durduruldu.'; }
        const s = shapes[i];
        onProgress?.({ stage: 'draw', done: i + 1, total: shapes.length });
        const tone = s.style?.lineColor === UP ? 'up' : s.style?.lineColor === DOWN ? 'down' : s.style?.lineColor === AMBER ? 'warn' : '';
        const dragLabel = `${toolTitle(tool)} (${i + 1}/${shapes.length})`;

        if (cursor && (s.type === 'box' || s.type === 'trendline' || s.type === 'fibretracement' || s.type === 'arrow') && s.anchors.length >= 2) {
          const [p1, p2] = s.anchors;
          const x = d().add(s.type, { anchors: [p1, p1], ...(s.style ? { style: s.style } : {}), ...s.extra });
          if (x) {
            ids.push(x.id);
            await cursor.dragShape(p1, p2, bars, {
              label: dragLabel,
              duration: s.type === 'box' ? 320 : 280,
              signal,
              tone,
              onProgress: (k) => {
                if (signal?.aborted) return;
                try { d().update(x.id, { anchors: [p1, lerpPt(p1, p2, k)] }); } catch { /* sessiz */ }
              },
            });
            if (!signal?.aborted) {
              try { d().update(x.id, { anchors: [p1, p2] }); } catch { /* sessiz */ }
            }
          }
        } else if (cursor && s.type === 'parallelchannel' && s.anchors.length >= 3) {
          const [p1, p2, p3] = s.anchors;
          const x = d().add(s.type, { anchors: [p1, p1, p1], ...(s.style ? { style: s.style } : {}), ...s.extra });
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
              try { d().update(x.id, { anchors: [p1, p2, p3] }); } catch { /* sessiz */ }
            }
          }
        } else {
          if (cursor && s.anchors[0]) {
            await cursor.moveTo(s.anchors[0], bars, { label: dragLabel, duration: 180, signal, tone });
          }
          const x = d().add(s.type, { anchors: s.anchors, ...(s.style ? { style: s.style } : {}), ...s.extra });
          if (x) ids.push(x.id);
        }
      }

      if (signal?.aborted) { this.rollbackIds(ids); return 'Çizim durduruldu.'; }
      // 3) Etiketleri son adımda tertemiz yerleştir
      for (const l of labels) {
        const x = d().add(l.type, { anchors: l.anchors, ...(l.style ? { style: l.style } : {}), ...l.extra });
        if (x) ids.push(x.id);
      }
      if (ids.length) this.owned[tool] = ids;
      return text;
    } catch (e) {
      this.rollbackIds(ids);
      throw e;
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
    const d = this.getChart().drawings;
    const [pl] = declutter([{ price }], Math.abs(price) * 0.1 || 1, { blockers: this.blockers() });
    const x = d.add('hline', { anchors: [{ time: Date.now(), price }], style: { lineColor: AMBER, lineWidth: 1, lineStyle: 'dashed' } });
    if (x) (this.owned.seviye ??= []).push(x.id);
    const t = d.add('text', { anchors: [{ time: Date.now(), price: pl.price }], text: label(name, AMBER, 'right', 'center') });
    if (t) (this.owned.seviye ??= []).push(t.id);
  }
  /**
   * Yapay zekânın tarif ettiği serbest çizim. Yerler yalnızca `points` içindeki gerçek noktalardan alınır;
   * tanınmayan nokta veya tür çizilmez. Her çizimden sonra `step` beklenir ki sırayla görünsün.
   */
  async sketch(items, points, allBars, step = async () => {}, hooks = {}) {
    this.remove('ozel');
    const bars = A.cleanTail(allBars).bars;
    const report = { processed: 0, skipped: 0, failures: [], drawn: 0 };
    this.lastSketch = report;
    if (bars.length < 20) { report.failures.push({ index: null, reason: 'bad_bar', field: 'bars' }); return []; }
    const a = A.atr(bars.slice(-250)), end = bars.at(-1), gap = Math.max(60_000, end.time - bars.at(-2).time);
    const at = new Map(points.map((p) => [p.id, p])), P = (id) => at.get(String(id ?? '').trim().toUpperCase());
    const ids = (this.owned.ozel = []), said = [];
    const signal = hooks.signal ?? null;
    const cursor = hooks.cursor ?? null;
    const d = () => this.getChart().drawings;
    const put = (type, anchors, style, text) => {
      const x = d().add(type, { anchors: anchors.map(({ time, price }) => ({ time, price })), ...(style ? { style } : {}), ...(text ? { text } : {}) });
      if (x) ids.push(x.id);
      return x;
    };
    const toneOf = (c) => (c === UP ? 'up' : c === DOWN ? 'down' : c === AMBER ? 'warn' : '');
    // Yazı noktadan sağa doğru uzar; son mumlara denk gelirse sola alınır ki kenarda kesilmesin.
    const spot = (k, dy = 0) => { const i = bars.findIndex((bar) => bar.time === k.time); return { time: bars[Math.max(0, Math.min(i, bars.length - 16))].time, price: k.price + dy }; };
    // Aşama 1: şekilleri ve etiket niyetlerini hesapla (henüz çizme).
    const jobs = [];
    (Array.isArray(items) ? items : []).slice(0, 9).forEach((it, index) => {
      if (!it || !it.kind) { report.skipped++; report.failures.push({ index, reason: 'unsupported_kind', field: `items[${index}].kind` }); return; }
      const midOf = () => {
        const pts = [P(it.from), P(it.to), ...(it.points ?? []).map(P)].filter(Boolean);
        return pts.length ? pts.reduce((s, p) => s + p.price, 0) / pts.length : null;
      };
      const c = resolveColor(it, midOf(), end.close);
      const name = String(it.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
      const [p, q] = [P(it?.from), P(it?.to)].sort((x, y) => (x?.time ?? 0) - (y?.time ?? 0));
      const many = (it?.points ?? []).map(P).filter(Boolean).sort((x, y) => x.time - y.time);
      const targets = [...new Map([p, q, P(it.at), P(it.through), ...many].filter(Boolean).map((x) => [`${x.time}|${x.price}`, x])).values()];
      const job = { targets, spec: null, label: null, said: null, color: c, name, index, tag: it.tag ?? name ?? it.kind };
      if (it?.kind === 'line' && ((p && q && p.time < q.time) || many.length >= 2)) {
        const [p1, p2] = p && q && p.time < q.time ? [p, q] : [many[0], many.at(-1)];
        if (p1 && p2 && p1.time < p2.time) {
          const now = p1.price + ((p2.price - p1.price) * (end.time - p1.time)) / (p2.time - p1.time);
          const extend = it.extend !== false && now > 0 && Math.abs(now / end.close - 1) < 0.3;
          const style = { lineColor: c, lineWidth: 2, extendRight: extend };
          if (it.dashed) style.lineStyle = 'dashed';
          job.spec = { type: 'trendline', anchors: [p1, p2], style };
          if (name) job.label = { value: name, color: c, time: spot(p1).time, price: p1.price, hAlign: 'left', vAlign: 'top' };
          if (extend) job.said = () => `${name || 'Çizgi'}: bugün ${tl(now)}`;
        }
      } else if (it?.kind === 'level' && (P(it.at) || many.length >= 1)) {
        const k = P(it.at) ?? many[0];
        if (Math.abs(k.price / end.close - 1) <= 0.5) {
          const style = { lineColor: c, lineWidth: 1, lineStyle: it.dashed === false ? 'solid' : 'dashed' };
          job.spec = { type: 'hray', anchors: [k], style };
          if (name) job.label = { value: name, color: c, time: end.time, price: k.price, hAlign: 'right', vAlign: k.price > end.close ? 'bottom' : 'top' };
          job.said = () => `${name || 'Seviye'}: ${tl(k.price)}`;
        } else {
          report.failures.push({ index, kind: 'level', reason: 'out_of_range', field: `items[${index}].at.price` });
        }
      } else if (it?.kind === 'zone' && many.length) {
        const rawZones = many.map((pt) => ({ low: pt.price, high: pt.price, time: pt.time, tag: it.tag ?? 'Bölge', side: pt.kind }));
        const merged = mergeZones(rawZones);
        const z = merged[0];
        let low = Math.min(z.low, z.high), high = Math.max(z.low, z.high);
        if (high - low > 6 * a) { report.skipped++; report.failures.push({ index, kind: 'zone', reason: 'out_of_range', field: `items[${index}].points` }); return; }
        if (high - low < 0.4 * a) { const m = (low + high) / 2; low = m - 0.2 * a; high = m + 0.2 * a; }
        // Aynı/iç içe AI kutularını engelle
        const dupZone = jobs.some((j) => {
          if (j.spec?.type !== 'box') return false;
          const jHi = Math.max(j.spec.anchors[0].price, j.spec.anchors[1].price);
          const jLo = Math.min(j.spec.anchors[0].price, j.spec.anchors[1].price);
          const inter = Math.min(high, jHi) - Math.max(low, jLo);
          return inter > 0 && inter / Math.min(high - low, jHi - jLo) >= 0.70;
        });
        if (dupZone) { report.skipped++; report.failures.push({ index, kind: 'zone', reason: 'duplicate', field: `items[${index}].points` }); return; }
        const midZ = (low + high) / 2;
        const fixedName = fixZoneLabel(name, midZ, end.close);
        const zoneColor = resolveColor(it, midZ, end.close);
        const zLblTime = bars.at(-Math.min(bars.length - 1, Math.max(8, Math.round(bars.length * 0.14)))).time;
        job.color = zoneColor;
        job.name = fixedName;
        job.spec = { type: 'box', anchors: [{ time: many[0].time, price: high }, { time: end.time + 12 * gap, price: low }], style: { lineColor: zoneColor, lineWidth: 1, fillColor: zoneColor + '1e' } };
        const mergedLbl = fixedName || `${z.tag} ${span({ low, high })}`;
        if (mergedLbl) job.label = { value: mergedLbl, color: zoneColor, time: zLblTime, price: midZ > end.close ? high : low, hAlign: 'center', vAlign: midZ > end.close ? 'bottom' : 'top' };
        job.said = () => `${mergedLbl}: ${span({ low, high })}`;
      } else if (it?.kind === 'arrow' && [P(it.from), P(it.to), ...many].filter(Boolean).length >= 2) {
        // A2: arrow(points:[{bar,price},{bar,price}], color|semantic, dashed, labelPosition, probability)
        const pts = [P(it.from), ...many, P(it.to)].filter(Boolean).sort((x, y) => x.time - y.time);
        const p1 = pts[0], p2 = pts.at(-1);
        if (p1 && p2 && p1.time !== p2.time) {
          const style = { lineColor: c, lineWidth: 2 };
          if (it.dashed) style.lineStyle = 'dashed';
          job.spec = { type: 'arrow', anchors: [p1, p2], style };
          if (it.probability != null) {
            const k = it.labelPosition === 'start' ? p1 : it.labelPosition === 'end' ? p2 : lerpPt(p1, p2, 0.5);
            const txt = `%${Math.round(it.probability * 100)}`;
            job.label = { value: name ? `${name} ${txt}` : txt, color: c, time: k.time, price: k.price + (it.labelPosition === 'end' ? 0.8 * a : -0.8 * a), hAlign: 'center', vAlign: 'center' };
            job.said = () => `${name || 'Ok'} ${txt}`;
          } else if (name) {
            const k = it.labelPosition === 'start' ? p1 : it.labelPosition === 'end' ? p2 : lerpPt(p1, p2, 0.5);
            job.label = { value: name, color: c, time: k.time, price: k.price, hAlign: 'center', vAlign: 'center' };
          }
        }
      } else if (it?.kind === 'path' && many.length >= 3) {
        const style = { lineColor: c, lineWidth: 2 };
        if (it.dashed) style.lineStyle = 'dashed';
        job.spec = { type: 'polyline', anchors: many, style };
        if (name) { const k = many[Math.floor(many.length / 2)], sp = spot(k, (k.kind === 'low' ? -1 : 1) * 0.8 * a); job.label = { value: name, color: c, time: sp.time, price: sp.price, hAlign: 'center', vAlign: 'center' }; job.said = () => name; }
      } else if (it?.kind === 'channel' && p && q && P(it.through) && p.time < q.time) {
        const r = P(it.through), on = (t) => p.price + ((q.price - p.price) * (t - p.time)) / (q.time - p.time);
        job.spec = { type: 'parallelchannel', anchors: [p, q, { time: (p.time + q.time) / 2, price: (p.price + q.price) / 2 + r.price - on(r.time) }], style: { lineColor: c, lineWidth: 1, fillColor: c + '14' } };
        job.said = () => name || 'Kanal';
      } else if (it?.kind === 'fib' && P(it.from) && P(it.to) && P(it.from) !== P(it.to)) {
        job.spec = { type: 'fibretracement', anchors: [P(it.from), P(it.to)], style: { lineWidth: 1 } };
        job.said = () => name || 'Fibonacci';
      } else if (it?.kind === 'note' && P(it.at) && name) {
        const k = P(it.at), sp = spot(k, k.kind === 'low' ? -0.6 * a : 1.6 * a);
        job.label = { value: name, color: c, time: sp.time, price: sp.price, hAlign: 'center', vAlign: 'center' };
      } else if (it?.kind === 'scenario' && P(it.to) && P(it.to).id !== 'SON') {
        const k = P(it.to);
        if (Math.abs(k.price / end.close - 1) > 0.3) { report.failures.push({ index, kind: 'scenario', reason: 'out_of_range', field: `items[${index}].to.price` }); return; }
        const style = { lineColor: c, lineWidth: 2, lineStyle: 'dashed' };
        job.spec = { type: 'arrow', anchors: [{ time: end.time, price: end.close }, { time: end.time + 14 * gap, price: k.price }], style };
        job.said = () => `${name || 'Olası yol'}: ${tl(k.price)}`;
      } else {
        report.skipped++;
        report.failures.push({ index, kind: it.kind, reason: 'bad_bar', field: `items[${index}].points` });
        return;
      }
      report.processed++;
      jobs.push(job);
    });
    // Aşama 2: etiketleri tek seferde diz (aralarında ve mevcut etiketlerle çakışmasınlar).
    const view = this.view();
    const li = jobs.filter((j) => j.label);
    const pRange = viewPrices(bars, view);
    li.forEach((j) => { if (j.label.hAlign !== 'right') j.label.time = clampViewTime(j.label.time, view, j.label.hAlign, j.label.price, pRange); });
    const placed = declutter(li.map((j) => ({ price: j.label.price })), viewRange(bars), { blockers: this.blockers() });
    li.forEach((j, i) => { j.labelAt = placed[i].hidden ? null : { time: j.label.time, price: placed[i].price }; });

    // Aşama 3: tespit taraması -> şekli gerçek koordinatlarda canlı sürükleyerek çiz -> etiket.
    const uniqueJobs = dedupePlan(jobs.filter((j) => j.spec).map((j) => ({ ...j.spec, extra: j })), d().all());
    const allowed = new Set(uniqueJobs.map((j) => j.extra.index));
    if (cursor && jobs.length) {
      await cursor.scan(jobs.filter((j) => allowed.has(j.index)).flatMap((j) => j.targets.slice(0, 1)), bars, { label: `${jobs.length} çizim tespit edildi`, signal, perMs: 85 });
    }
    for (let idx = 0; idx < jobs.length; idx++) {
      if (signal?.aborted) { this.rollbackIds(ids); return []; }
      const j = jobs[idx];
      if (!allowed.has(j.index)) { report.skipped++; continue; }
      hooks.onProgress?.({ stage: 'draw', done: idx + 1, total: jobs.length, label: j.name || '' });
      const tone = toneOf(j.color);
      const dragTag = j.name ? `${j.name}` : `Çizim ${idx + 1}/${jobs.length}`;
      let ok = true;

      if (j.spec) {
        const { type, anchors, style } = j.spec;
        if (cursor && (type === 'box' || type === 'trendline' || type === 'fibretracement' || type === 'arrow') && anchors.length >= 2) {
          const [p1, p2] = anchors;
          const x = put(type, [p1, p1], style);
          ok = !!x;
          if (x) {
            await cursor.dragShape(p1, p2, bars, {
              label: dragTag, duration: type === 'box' ? 320 : 280, signal, tone,
              onProgress: (k) => {
                if (signal?.aborted) return;
                try { d().update(x.id, { anchors: [p1, lerpPt(p1, p2, k)] }); } catch { /* sessiz */ }
              },
            });
            if (!signal?.aborted) {
              try { d().update(x.id, { anchors: [p1, p2] }); } catch { /* sessiz */ }
            }
          }
        } else if (cursor && type === 'parallelchannel' && anchors.length >= 3) {
          const [p1, p2, p3] = anchors;
          const x = put(type, [p1, p1, p1], style);
          ok = !!x;
          if (x) {
            await cursor.dragShape(p1, p2, bars, {
              label: dragTag, duration: 280, signal, tone,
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
              try { d().update(x.id, { anchors: [p1, p2, p3] }); } catch { /* sessiz */ }
            }
          }
        } else {
          if (j.targets.length && hooks.beforeItem) await hooks.beforeItem(j.targets);
          else if (cursor && anchors[0]) await cursor.moveTo(anchors[0], bars, { label: dragTag, duration: 180, signal, tone });
          ok = !!put(type, anchors, style);
        }
      }
      if (signal?.aborted) { this.rollbackIds(ids); return []; }
      if (ok) {
        if (j.labelAt) put('text', [j.labelAt], {}, label(j.label.value, j.label.color, j.label.hAlign, j.label.vAlign));
        if (j.said) said.push(j.said());
        await step();
      } else {
        report.skipped++;
        report.failures.push({ index: j.index, kind: j.spec?.type, reason: 'render_failed', field: `items[${j.index}]` });
      }
    }
    report.drawn = ids.length;
    report.skipped = Math.max(0, (items ?? []).length - report.processed);
    if (!ids.length) delete this.owned.ozel;
    return said;
  }
  clear() { this.getChart().drawings.clear(); for (const k of Object.keys(this.owned)) delete this.owned[k]; }
}
