// Fiyat analizi: saf fonksiyonlar. Girdi: [{time, open, high, low, close, volume}], eskiden yeniye.
// Yapay zekâ bu dosyada yoktur; çizilen her seviye buradan, gerçek mumlardan hesaplanır.
//
// TEK MOTOR (v7.5.2): bu dosya Worker'daki `src/lib/analysis.js` ile aynı sonuçları üretmek
// zorundadır. Eşitlik `borsam/test/engine-parity.test.mjs` ile kilitlidir — bir motora düzeltme
// yaparken diğerini de güncelleyin (aksi halde aynı hisse telefonda ve bulutta farklı görünür).

/** BOR-20: trend çizgisi bandı çok darsa (fiyatın %0,15'i) anlamsızdır; gecerli:false döner. */
export function trendBand(sup, res, price) {
  const alt = sup ? round(sup.now) : null;
  const ust = res ? round(res.now) : null;
  if (alt == null && ust == null) return null;
  if (alt != null && ust != null && price > 0) {
    const span = Math.abs(ust - alt);
    const bandYuzde = round((span / price) * 100);
    if (span < price * 0.0015) {
      return { alt, ust, bandYuzde, gecerli: false, not: 'Bant fiyatın %0,15 inden dar; yatay seviye olarak kullanılmaz.' };
    }
    return { alt, ust, bandYuzde, gecerli: true };
  }
  return { alt, ust, bandYuzde: null, gecerli: true };
}

const last = (a) => a[a.length - 1];
const tr = (v, d = 2) => v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const round = (v) => Math.round(v * 100) / 100;

/** Ardışık bar zaman aralığının medyanı (ms): kapanış zamanını hesaplamak için. */
export function barSpanMs(bars) {
  const gaps = [];
  for (let i = Math.max(1, bars.length - 30); i < bars.length; i++) {
    const d = bars[i].time - bars[i - 1].time;
    if (d > 0) gaps.push(d);
  }
  if (!gaps.length) return 86_400_000;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

export function sma(values, n) {
  if (values.length < n) return null;
  let s = 0;
  for (let i = values.length - n; i < values.length; i++) s += values[i];
  return s / n;
}

export function atr(bars, n = 14) {
  if (bars.length < 2) return 0;
  const tr = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1].close;
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - p), Math.abs(b.low - p)));
  }
  const m = Math.min(n, tr.length);
  let a = tr.slice(0, m).reduce((x, y) => x + y, 0) / m;
  for (let i = m; i < tr.length; i++) a = (a * (m - 1) + tr[i]) / m;
  return a;
}

export function rsi(closes, n = 14) {
  if (closes.length <= n) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) g += d; else l -= d;
  }
  g /= n; l /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n;
    l = (l * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (l === 0) return g === 0 ? 50 : 100;
  return 100 - 100 / (1 + g / l);
}

/** Bölünme/bedelsiz gibi düzeltilmemiş sıçramaların öncesini analiz dışı bırakır.
 *  Ayrıca Yahoo'nun 15dk/1D serilerindeki `volume=0, O=H=L=C` yer tutucu barlarını
 *  (seans ilk/açılış öncesi veya boş kapanış barları) göstergelerden ve skordan çıkarır (C1).
 */
export function isSyntheticBar(b) {
  return Boolean(b) && (b.volume ?? 0) === 0 && b.open === b.high && b.high === b.low && b.low === b.close;
}

const TF_MS = { 1: 60_000, 5: 300_000, 15: 900_000, 30: 1_800_000, 60: 3_600_000, 120: 7_200_000, 240: 14_400_000, D: 86_400_000, W: 604_800_000, M: 2_592_000_000 };
export const BIST_DAILY_SPAN_MS = 8 * 3600_000 + 40 * 60_000; // 09:30 → 18:10 TRT

/** Son kapanmış barlar. BIST günlük barında 24 saat değil, gerçek seans kapanışı esas alınır. */
export function closedBars(bars, tf = 'D', now = Date.now(), isBist = false) {
  const t = String(tf ?? 'D').toUpperCase().replace(/^1([DWM])$/, '$1');
  const step = TF_MS[t] ?? 86_400_000;
  const real = (Array.isArray(bars) ? bars : []).filter((b) => !isSyntheticBar(b));
  const done = real.filter((b) => b.time + (isBist && t === 'D' ? BIST_DAILY_SPAN_MS : step) <= now);
  return done.length >= 20 ? done : real;
}

export function cleanTail(bars, limit = 0.3) {
  const placeholders = [];
  const stripped = [];
  for (const b of bars) {
    if (isSyntheticBar(b)) placeholders.push(b.time);
    else stripped.push(b);
  }
  const syntheticBarsExcluded = placeholders.length;
  let jump = null;
  let out = stripped;
  for (let i = stripped.length - 1; i > 0; i--) {
    const j = stripped[i].open / stripped[i - 1].close - 1;
    if (Math.abs(j) > limit) {
      out = stripped.slice(i);
      jump = { time: stripped[i].time, pct: round(j * 100) };
      break;
    }
  }
  return {
    bars: out,
    jump,
    syntheticBarsExcluded,
    cleanTailApplied: jump != null || syntheticBarsExcluded > 0,
    syntheticTimes: placeholders,
  };
}

/** Tek zone motoru: cloud `draw_layer("destek")` ve `get_full_analysis` aynı bölgeleri üretir (B1).
 *  Filtreler (E1): minTouches, exclude (ör. ["fibonacci"]), maxDistancePct.
 */
export function zoneSet(bars, opts = {}) {
  const clean = cleanTail(bars);
  const b = clean.bars;
  // BOR-15: zoneId öneki zaman diliminden üretilir (15-…), aksi halde günlük öneki kalıyordu.
  const tfPrefix = String(opts.tf ?? opts.timeframe ?? 'D');
  if (b.length < 20) return { zones: [], barsUsed: b.length, zonesFrom: 'supportResistance', asOf: null, syntheticBarsExcluded: clean.syntheticBarsExcluded, cleanTailApplied: clean.cleanTailApplied };
  const minTouches = Number.isFinite(Number(opts.minTouches)) ? Math.max(1, Math.round(Number(opts.minTouches))) : null;
  const maxDistancePct = Number.isFinite(Number(opts.maxDistancePct)) ? Math.max(0, Number(opts.maxDistancePct)) : null;
  const price = b.at(-1).close;
  let zones = supportResistance(b).map((z) => {
    const low = round(z.low), high = round(z.high), mid = round(z.mid);
    const zoneId = `${tfPrefix}-${z.side === 'support' ? 'D' : 'R'}-${Math.round(low * 100)}-${Math.round(high * 100)}`;
    return {
      side: z.side, low, high, mid,
      touches: z.touches, from: z.from, to: z.to, rank: z.rank, zoneId,
      widthAtr: z.widthAtr ?? null, lowConfidenceZone: Boolean(z.lowConfidenceZone),
      ...(z.lowConfidenceZone ? { originalLow: z.originalLow, originalHigh: z.originalHigh } : {}),
    };
  });
  if (minTouches != null) zones = zones.filter((z) => z.touches >= minTouches);
  if (maxDistancePct != null) zones = zones.filter((z) => Math.abs(z.mid / price - 1) * 100 <= maxDistancePct);
  return {
    zones,
    barsUsed: b.length,
    zonesFrom: 'supportResistance',
    asOf: new Date(b.at(-1).time).toISOString(),
    syntheticBarsExcluded: clean.syntheticBarsExcluded,
    cleanTailApplied: clean.cleanTailApplied,
  };
}

/** Sağında ve solunda `w` mum boyunca aşılmamış tepe ve dipler. */
export function pivots(bars, w = 3) {
  const out = [];
  for (let i = w; i < bars.length - w; i++) {
    let hi = true, lo = true;
    for (let k = i - w; k <= i + w && (hi || lo); k++) {
      if (k === i) continue;
      // Eşitlikte soldaki kazanır, böylece düz tepede tek nokta kalır.
      if (bars[k].high > bars[i].high || (k < i && bars[k].high === bars[i].high)) hi = false;
      if (bars[k].low < bars[i].low || (k < i && bars[k].low === bars[i].low)) lo = false;
    }
    if (hi) out.push({ i, time: bars[i].time, price: bars[i].high, kind: 'high' });
    if (lo) out.push({ i, time: bars[i].time, price: bars[i].low, kind: 'low' });
  }
  return out;
}

/** Tepe-dip-tepe sırasına sokar; art arda gelen aynı türden en uç olanı tutar. */
export function alternate(points) {
  const out = [];
  for (const p of points) {
    const q = last(out);
    if (!q || q.kind !== p.kind) out.push(p);
    else if (p.kind === 'high' ? p.price > q.price : p.price < q.price) out[out.length - 1] = p;
  }
  return out;
}

/**
 * Aynı yöndeki iç içe veya belirgin örtüşen fiyat bölgelerini tekilleştirir.
 * Küçük kutu büyük kutunun içindeyse ya da kesişim / küçük kutu >= `overlap` ise öncelikli olan kalır.
 */
export function suppressOverlaps(items, { overlap = 0.45, sameDir = true, keep = 'score' } = {}) {
  if (!Array.isArray(items) || items.length < 2) return items ?? [];
  const dirOf = (z) => z.side ?? (z.up === true ? 'up' : z.up === false ? 'down' : z.tur ?? 'any');
  const heightOf = (z) => Math.max(1e-9, (z.high ?? z.ust ?? 0) - (z.low ?? z.alt ?? 0));
  const loOf = (z) => z.low ?? z.alt ?? 0;
  const hiOf = (z) => z.high ?? z.ust ?? 0;
  const ranked = [...items].sort((a, b) => {
    if (keep === 'rank') return (b.rank ?? 0) - (a.rank ?? 0);
    if (keep === 'largest') return heightOf(b) - heightOf(a);
    return (a.dist ?? 0) - (b.dist ?? 0);
  });
  const kept = [];
  for (const cand of ranked) {
    const cLo = loOf(cand), cHi = hiOf(cand), cH = heightOf(cand), cD = dirOf(cand);
    const hits = kept.some((k) => {
      if (sameDir && dirOf(k) !== cD) return false;
      const inter = Math.min(cHi, hiOf(k)) - Math.max(cLo, loOf(k));
      if (inter <= 0) return false;
      const minH = Math.min(cH, heightOf(k));
      return inter / minH >= overlap;
    });
    if (!hits) kept.push(cand);
  }
  return kept;
}

/** Tekrar tekrar dönülen fiyat bölgeleri. */
export function supportResistance(all, { lookback = 250, perSide = 2 } = {}) {
  const bars = all.slice(-lookback);
  if (bars.length < 20) return [];
  const a = atr(bars), price = last(bars).close, n = bars.length;
  const pts = pivots(bars, 3).sort((x, y) => x.price - y.price);
  const groups = [];
  for (const p of pts) {
    const g = last(groups);
    if (g && p.price - g.sum / g.pts.length <= 0.6 * a && p.price - g.pts[0].price <= 1.2 * a) {
      g.pts.push(p); g.sum += p.price;
    } else groups.push({ pts: [p], sum: p.price });
  }
  const zones = groups.filter((g) => g.pts.length >= 2).map((g) => {
    const mid = g.sum / g.pts.length;
    let low = g.pts[0].price, high = last(g.pts).price;
    const min = 0.25 * a;
    if (high - low < min) { low = mid - min / 2; high = mid + min / 2; }
    // BOR-33: bölge genişliği standardı — maks. 1,2×ATR. Aşarsa geometri ATR'ye sıkıştırılır ve
    // düşük güven işaretlenir (orijinal sınırlar da döner, sessizce kaybolmaz).
    const maxWidth = 1.2 * a;
    let widthAtr = a > 0 ? round((high - low) / a) : null;
    let lowConfidenceZone = false;
    const originalLow = round(low), originalHigh = round(high);
    if (a > 0 && (high - low) > maxWidth) {
      lowConfidenceZone = true;
      low = mid - maxWidth / 2;
      high = mid + maxWidth / 2;
      widthAtr = round(maxWidth / a);
    }
    const score = g.pts.reduce((s, p) => s + 0.5 ** ((n - 1 - p.i) / 100), 0);
    return {
      side: mid <= price ? 'support' : 'resistance', low, high, mid, touches: g.pts.length,
      from: Math.min(...g.pts.map((p) => p.time)), to: last(bars).time,
      rank: score / (1 + Math.abs(mid - price) / (6 * a)),
      widthAtr, lowConfidenceZone, originalLow, originalHigh,
    };
  });
  const pick = (side) => suppressOverlaps(
    zones.filter((z) => z.side === side && Math.abs(z.mid / price - 1) <= 0.35).sort((x, y) => y.rank - x.rank),
    { overlap: 0.4, sameDir: true, keep: 'rank' },
  ).slice(0, perSide).sort((x, y) => Math.abs(x.mid - price) - Math.abs(y.mid - price));
  return [...pick('support'), ...pick('resistance')];
}

function bestLine(bars, pts, side, a) {
  const n = bars.length;
  const at = (l, i) => l.p.price + ((l.q.price - l.p.price) * (i - l.p.i)) / (l.q.i - l.p.i);
  let best = null;
  for (let x = 0; x < pts.length; x++) for (let y = x + 1; y < pts.length; y++) {
    const l = { p: pts[x], q: pts[y] };
    if (l.q.i - l.p.i < 10) continue;
    let ok = true;
    for (let i = l.p.i; i < n && ok; i++) {
      const d = side === 'low' ? at(l, i) - bars[i].close : bars[i].close - at(l, i);
      if (d > 0.15 * a) ok = false;
    }
    if (!ok) continue;
    const now = at(l, n - 1);
    if (Math.abs(now - last(bars).close) > 8 * a) continue; // fiyattan kopmuş çizgi işe yaramaz
    const touches = pts.filter((p) => p.i >= l.p.i && Math.abs(p.price - at(l, p.i)) <= 0.35 * a).length;
    const score = touches * 3 + (l.q.i - l.p.i) / n * 4 + l.q.i / n * 3 - Math.abs(now - last(bars).close) / a * 0.5;
    if (!best || score > best.score) best = { ...l, touches, score, now, slope: (l.q.price - l.p.price) / (l.q.i - l.p.i) };
  }
  return best;
}

/** Kapanışların kırmadığı, en çok temaslı alt ve üst trend çizgisi. */
export function trendLines(all, { lookback = 160 } = {}) {
  const bars = all.slice(-lookback);
  if (bars.length < 30) return { support: null, resistance: null };
  const a = atr(bars), p = pivots(bars, 4);
  return {
    support: bestLine(bars, p.filter((x) => x.kind === 'low'), 'low', a),
    resistance: bestLine(bars, p.filter((x) => x.kind === 'high'), 'high', a),
  };
}

/** En iyi trend çizgisi ve onun karşı ucundan geçen paraleli. */
export function channel(all, { lookback = 160 } = {}) {
  const bars = all.slice(-lookback);
  const t = trendLines(all, { lookback });
  const base = [t.support, t.resistance].filter(Boolean).sort((x, y) => y.score - x.score)[0];
  if (!base) return null;
  const up = base === t.support, b0 = bars[base.p.i];
  let off = 0;
  for (let i = base.p.i; i < bars.length; i++) {
    const line = base.p.price + base.slope * (i - base.p.i);
    off = up ? Math.max(off, bars[i].high - line) : Math.min(off, bars[i].low - line);
  }
  const end = bars.length - 1, endPrice = base.p.price + base.slope * (end - base.p.i);
  return {
    a: { time: b0.time, price: base.p.price }, b: { time: bars[end].time, price: endPrice },
    offset: off, lower: up ? endPrice : endPrice + off, upper: up ? endPrice + off : endPrice, slope: base.slope,
  };
}

/** Son dönemin en büyük salınımı ve geri çekilme oranları. */
export function fibonacci(all, { lookback = 120 } = {}) {
  const bars = all.slice(-lookback);
  if (bars.length < 20) return null;
  let h = 0, l = 0;
  bars.forEach((b, i) => { if (b.high >= bars[h].high) h = i; if (b.low <= bars[l].low) l = i; });
  if (h === l) return null;
  const hi = { time: bars[h].time, price: bars[h].high }, lo = { time: bars[l].time, price: bars[l].low };
  const up = l < h, start = up ? lo : hi, end = up ? hi : lo;
  const levels = Object.fromEntries([0.236, 0.382, 0.5, 0.618, 0.786].map((r) => [r, end.price + (start.price - end.price) * r]));
  return { up, start, end, levels };
}

/** Yükselen/alçalan tepe ve dipler. */
export function structure(all, { lookback = 160, count = 8 } = {}) {
  const bars = all.slice(-lookback);
  const pts = alternate(pivots(bars, 5));
  const prev = {}, out = [];
  for (const p of pts) {
    const q = prev[p.kind];
    if (q) out.push({ ...p, label: p.kind === 'high' ? (p.price > q.price ? 'YT' : 'AT') : (p.price > q.price ? 'YD' : 'AD') });
    prev[p.kind] = p;
  }
  const h = out.filter((p) => p.kind === 'high').at(-1), l = out.filter((p) => p.kind === 'low').at(-1);
  let trend = 'yatay';
  if (h && l) {
    if (h.label === 'YT' && l.label === 'YD') trend = 'yukarı';
    if (h.label === 'AT' && l.label === 'AD') trend = 'aşağı';
  }
  const c = last(bars)?.close;
  const broke = h && c > h.price ? 'yukarı' : l && c < l.price ? 'aşağı' : null;
  // Tekdüze (monoton) seride gerçek lokal pivot yoktur; uydurma tepe/dip
  // üretmek yerine bunu açıkça işaretliyoruz. `trend:'yatay'` nötr skor için
  // geri dönüş olsa da yapı kanıtı eksik sayılmalıdır.
  const insufficient = out.length < 2 || !h || !l;
  return {
    points: out.slice(-count), trend, broke, lastHigh: h?.price ?? null, lastLow: l?.price ?? null,
    pivotCount: out.length,
    status: insufficient ? 'insufficient_pivots' : 'ok',
    ...(insufficient ? { reason: 'insufficient_pivots' } : {}),
  };
}

/** Tamamen kapanmamış üç mumluk fiyat boşlukları (iç içe / %45+ örtüşenler elenir). */
export function fairValueGaps(all, { lookback = 180, max = 4 } = {}) {
  const bars = all.slice(-lookback), a = atr(bars), price = last(bars)?.close, out = [];
  for (let i = 1; i < bars.length - 1; i++) {
    const p = bars[i - 1], n = bars[i + 1], rest = bars.slice(i + 2);
    if (n.low - p.high >= 0.25 * a && !rest.some((b) => b.low <= p.high))
      out.push({ up: true, low: p.high, high: n.low, time: bars[i].time, at: (p.high + n.low) / 2, dist: Math.abs((p.high + n.low) / 2 - price) });
    if (p.low - n.high >= 0.25 * a && !rest.some((b) => b.high >= p.low))
      out.push({ up: false, low: n.high, high: p.low, time: bars[i].time, at: (p.low + n.high) / 2, dist: Math.abs((p.low + n.high) / 2 - price) });
  }
  const dedup = suppressOverlaps(out, { overlap: 0.45, sameDir: true, keep: 'score' });
  return dedup.sort((x, y) => x.dist - y.dist).slice(0, max);
}

/** Yapıyı kıran hareketten önceki son ters mum; kapanışla delinmemiş ve örtüşmeyen olanlar. */
export function orderBlocks(all, { lookback = 180, perSide = 2 } = {}) {
  const bars = all.slice(-lookback), price = last(bars)?.close, piv = pivots(bars, 4), found = new Map();
  for (const p of piv) {
    const up = p.kind === 'high';
    let b = -1;
    for (let i = p.i + 1; i < bars.length; i++) if (up ? bars[i].close > p.price : bars[i].close < p.price) { b = i; break; }
    if (b < 0 || b - p.i > 60) continue;
    // Kırılımı başlatan uç nokta, sonra ondan geriye doğru son ters mum.
    let e = p.i + 1;
    for (let i = p.i + 1; i <= b; i++) if (up ? bars[i].low < bars[e].low : bars[i].high > bars[e].high) e = i;
    let o = -1;
    for (let i = Math.min(e + 1, b - 1); i >= Math.max(p.i, e - 4); i--) if (up ? bars[i].close < bars[i].open : bars[i].close > bars[i].open) { o = i; break; }
    if (o < 0) continue;
    const low = bars[o].low, high = bars[o].high;
    if (bars.slice(b + 1).some((x) => (up ? x.close < low : x.close > high))) continue;
    if (up ? low > price : high < price) continue;
    found.set(o, { up, low, high, time: bars[o].time, at: (low + high) / 2, dist: Math.abs((low + high) / 2 - price) });
  }
  const near = (x, y) => x.dist - y.dist;
  const v = [...found.values()];
  return [
    ...suppressOverlaps(v.filter((z) => z.up), { overlap: 0.45, sameDir: true, keep: 'score' }).sort(near).slice(0, perSide),
    ...suppressOverlaps(v.filter((z) => !z.up), { overlap: 0.45, sameDir: true, keep: 'score' }).sort(near).slice(0, perSide),
  ];
}

/** Henüz alınmamış tepe ve dipler. */
export function liquidity(all, { lookback = 180, perSide = 2 } = {}) {
  const bars = all.slice(-lookback), price = last(bars)?.close, out = [];
  for (const p of pivots(bars, 5)) {
    const swept = bars.slice(p.i + 1).some((b) => (p.kind === 'high' ? b.high > p.price : b.low < p.price));
    if (!swept) out.push({ kind: p.kind, price: p.price, time: p.time });
  }
  const near = (x, y) => Math.abs(x.price - price) - Math.abs(y.price - price);
  return [...out.filter((x) => x.kind === 'high').sort(near).slice(0, perSide), ...out.filter((x) => x.kind === 'low').sort(near).slice(0, perSide)];
}

/** Yapıya ve bölgelere dayalı örnek işlem senaryosu (long veya short). Yeterli mum yoksa noPattern döner. */
export function tradePlan(all, opts = {}) {
  if (!Array.isArray(all) || all.length < 60) {
    return { ok: false, noPattern: true, reason: 'Yeterli geçmiş veri yok (en az 60 mum gerekir).' };
  }
  const a = Math.max(1e-6, atr(all.slice(-250))), entry = last(all).close, st = structure(all);
  const z = supportResistance(all, { perSide: 4 });
  const wantDir = String(opts?.direction ?? '').toLowerCase();
  const dir = wantDir === 'short' || wantDir === 'long' ? wantDir : (st.trend === 'aşağı' ? 'short' : 'long');

  if (dir === 'short') {
    const res = z.filter((x) => x.side === 'resistance' && x.high > entry).sort((x, y) => x.high - y.high);
    let stop = null;
    for (const r of res) { const v = r.high + 0.3 * a, d = v - entry; if (d >= 0.8 * a && d <= 4 * a) { stop = v; break; } }
    const stopFrom = stop == null ? 'oynaklık' : 'direnç';
    if (stop == null) stop = entry + 2 * a;
    const risk = Math.max(1e-6, stop - entry);
    const sup = z.filter((x) => x.side === 'support' && x.high < entry).sort((x, y) => y.high - x.high)[0];
    let target = sup ? sup.high : entry - 2 * risk;
    let targetFrom = sup ? 'destek' : '2 kat risk';
    let rr = (entry - target) / risk;
    if (rr < 1) { target = Math.max(0.01, entry - 1.5 * risk); targetFrom = '1.5 kat risk (örnek)'; rr = (entry - target) / risk; }
    return { ok: true, direction: 'short', entry, stop, target, rr, stopFrom, targetFrom, illustrative: true };
  }

  const sup = z.filter((x) => x.side === 'support' && x.low < entry).sort((x, y) => y.low - x.low);
  let stop = null;
  for (const s of sup) { const v = s.low - 0.3 * a, d = entry - v; if (d >= 0.8 * a && d <= 4 * a) { stop = v; break; } }
  const stopFrom = stop == null ? 'oynaklık' : 'destek';
  if (stop == null) stop = entry - 2 * a;
  const risk = Math.max(1e-6, entry - stop);
  const res = z.filter((x) => x.side === 'resistance' && x.low > entry).sort((x, y) => x.low - y.low)[0];
  let target = res ? res.low : entry + 2 * risk;
  let targetFrom = res ? 'direnç' : '2 kat risk';
  let rr = (target - entry) / risk;
  if (rr < 1) {
    // Yakın dirençte düşük R:R olsa da plan katmanı render_failed vermesin; net etiketli 1.5R örnek hedef çiz.
    const minTarget = entry + 1.5 * risk;
    if (!res || target < minTarget) {
      target = minTarget;
      targetFrom = '1.5 kat risk (örnek)';
      rr = (target - entry) / risk;
    }
  }
  return { ok: true, direction: 'long', entry, stop, target, rr, stopFrom, targetFrom, illustrative: true };
}

const fit = (pts) => {
  const n = pts.length, mx = pts.reduce((s, p) => s + p.i, 0) / n, my = pts.reduce((s, p) => s + p.price, 0) / n;
  const d = pts.reduce((s, p) => s + (p.i - mx) ** 2, 0), k = d ? pts.reduce((s, p) => s + (p.i - mx) * (p.price - my), 0) / d : 0;
  const at = (i) => my + k * (i - mx);
  return { k, at, err: Math.max(...pts.map((p) => Math.abs(p.price - at(p.i)))) };
};

/** Son mumlarda oluşan klasik formasyonlar. Tamamlanmamışsa `state` bunu söyler. */
export function patterns(all, { lookback = 180 } = {}) {
  const bars = all.slice(-lookback), n = bars.length, out = [];
  if (n < 40) return out;
  const a = atr(bars), close = last(bars).close, pts = alternate(pivots(bars, 4));
  const point = (i, price) => ({ time: bars[i].time, price });

  // Omuz baş omuz ve tersi
  const five = pts.slice(-5);
  if (five.length === 5 && n - 1 - five[4].i <= 40) {
    const up = five[0].kind === 'high', s = up ? 1 : -1, [l, x, h, y, r] = five;
    if (s * (h.price - l.price) >= a && s * (h.price - r.price) >= a && Math.abs(l.price - r.price) <= 1.5 * a && Math.abs(x.price - y.price) <= 2 * a) {
      const neck = y.price + ((y.price - x.price) / (y.i - x.i)) * (n - 1 - y.i);
      if (s * (close - h.price) < 0) out.push({
        name: up ? 'Omuz baş omuz' : 'Ters omuz baş omuz', up: !up, level: neck, state: s * (neck - close) > 0 ? 'boyun çizgisi kırıldı' : 'boyun çizgisi henüz kırılmadı',
        path: five.map((p) => point(p.i, p.price)), lines: [[point(x.i, x.price), point(n - 1, neck)]],
      });
    }
  }
  // İkili tepe ve dip
  const twins = [];
  if (!out.length) for (const kind of ['high', 'low']) {
    const same = pts.filter((p) => p.kind === kind).slice(-2), s = kind === 'high' ? 1 : -1;
    if (same.length < 2 || same[1].i - same[0].i < 8 || n - 1 - same[1].i > 40) continue;
    const mid = pts.find((p) => p.kind !== kind && p.i > same[0].i && p.i < same[1].i);
    if (!mid || Math.abs(same[0].price - same[1].price) > 0.8 * a) continue;
    if (Math.min(s * (same[0].price - mid.price), s * (same[1].price - mid.price)) < 3 * a) continue;
    if (s * (close - s * Math.max(s * same[0].price, s * same[1].price)) > 0.3 * a) continue; // seviye aşıldıysa formasyon bozulmuştur
    twins.push({
      end: same[1].i, name: kind === 'high' ? 'İkili tepe' : 'İkili dip', up: kind === 'low', level: mid.price, state: s * (mid.price - close) > 0 ? 'ara seviye kırıldı' : 'ara seviye henüz kırılmadı',
      path: [same[0], mid, same[1]].map((p) => point(p.i, p.price)), lines: [[point(mid.i, mid.price), point(n - 1, mid.price)]],
    });
  }
  if (twins.length) out.push(twins.sort((x, y) => y.end - x.end)[0]); // ikisi birden varsa yenisi geçerlidir
  // Üçgen ve kama
  for (const count of [4, 3]) {
    const hs = pts.filter((p) => p.kind === 'high').slice(-count), ls = pts.filter((p) => p.kind === 'low').slice(-count);
    if (hs.length < count || ls.length < count) continue;
    const i0 = Math.min(hs[0].i, ls[0].i), i1 = n - 1, u = fit(hs), l = fit(ls);
    const g0 = u.at(i0) - l.at(i0), g1 = u.at(i1) - l.at(i1), span = i1 - i0;
    if (span < 20 || g1 <= 0.3 * a || g1 > 0.7 * g0 || u.err > 0.9 * a || l.err > 0.9 * a) continue;
    if (close > u.at(i1) + 1.5 * a || close < l.at(i1) - 1.5 * a) continue;
    const dir = (k) => (Math.abs(k * span) < 1.2 * a ? 0 : Math.sign(k)), du = dir(u.k), dl = dir(l.k);
    const name = du === 0 && dl > 0 ? 'Yükselen üçgen' : dl === 0 && du < 0 ? 'Alçalan üçgen' : du < 0 && dl > 0 ? 'Simetrik üçgen' : du > 0 && dl > 0 ? 'Yükselen kama' : du < 0 && dl < 0 ? 'Alçalan kama' : null;
    if (!name) continue;
    out.push({
      name, up: name === 'Yükselen üçgen' || name === 'Alçalan kama', level: null, low: l.at(i1), high: u.at(i1),
      state: close > u.at(i1) ? 'yukarı çıkış var' : close < l.at(i1) ? 'aşağı çıkış var' : 'fiyat hâlâ içinde',
      path: null, lines: [[point(i0, u.at(i0)), point(i1, u.at(i1))], [point(i0, l.at(i0)), point(i1, l.at(i1))]],
    });
    break;
  }
  return out;
}

/** Yapay zekânın çizimde kullanabileceği gerçek noktalar: önemli tepeler, dipler ve son kapanış. */
export function anchors(all, { lookback = 250, max = 26 } = {}) {
  const bars = all.slice(-lookback), big = alternate(pivots(bars, 8)), near = alternate(pivots(bars, 3)).slice(-10);
  const vol = bars.map((b) => b.volume ?? 0), seen = new Set(), list = [];
  for (const p of [...near.reverse(), ...big.reverse()]) {
    const k = `${p.time}${p.kind}`;
    if (seen.has(k) || list.length >= max) continue;
    seen.add(k); list.push(p);
  }
  list.sort((x, y) => x.i - y.i);
  const out = list.map((p, k) => {
    const base = sma(vol.slice(Math.max(0, p.i - 20), p.i), Math.min(20, p.i));
    return { id: `P${k + 1}`, time: p.time, price: p.price, kind: p.kind, vol: base ? round(vol[p.i] / base) : null };
  });
  out.push({ id: 'SON', time: last(bars).time, price: last(bars).close, kind: 'son', vol: null });
  return out;
}

/** Üstel hareketli ortalama serisi (ilk değer SMA ile başlar). */
export function emaSeries(values, n) {
  if (!values.length || n < 1) return [];
  const k = 2 / (n + 1), out = [];
  let e = values.slice(0, Math.min(n, values.length)).reduce((s, v) => s + v, 0) / Math.min(n, values.length);
  values.forEach((v, i) => { if (i === 0) e = v; else if (i < n) { e = values.slice(0, i + 1).reduce((s, x) => s + x, 0) / (i + 1); } else e = v * k + e * (1 - k); out.push(e); });
  return out;
}

/** MACD (12,26,9): {macd, signal, hist} son değerleri; veri azsa null alanlar. */
export function macd(closes, { fast = 12, slow = 26, signal = 9 } = {}) {
  if (closes.length < slow + signal) return { macd: null, signal: null, hist: null };
  const ef = emaSeries(closes, fast), es = emaSeries(closes, slow);
  const line = closes.map((_, i) => ef[i] - es[i]);
  const sig = emaSeries(line, signal);
  return { macd: round(line.at(-1)), signal: round(sig.at(-1)), hist: round(line.at(-1) - sig.at(-1)) };
}

/** Bollinger bantları (20, 2): orta/üst/alt, bant genişliği % ve fiyatın bant içi konumu (0-1). */
export function bollinger(closes, n = 20, mult = 2) {
  if (closes.length < n) return null;
  const w = closes.slice(-n), mid = w.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(w.reduce((s, v) => s + (v - mid) ** 2, 0) / n);
  const upper = mid + mult * sd, lower = mid - mult * sd, price = closes.at(-1);
  return {
    orta: round(mid), ust: round(upper), alt: round(lower),
    genislikYuzde: mid ? round(((upper - lower) / mid) * 100) : null,
    konum: upper > lower ? round((price - lower) / (upper - lower)) : 0.5,
  };
}

/** SMA serisi: her bar için son n kapanışın ortalaması (yetersiz veride null). Son değer sma() ile aynıdır. */
export function smaSeries(values, n) {
  const out = new Array(values.length).fill(null);
  if (!values.length || n < 1) return out;
  let s = 0;
  for (let i = 0; i < values.length; i++) {
    s += values[i];
    if (i >= n) s -= values[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

/** RSI serisi (Wilder): her barın RSI değeri; son değer rsi() ile birebir aynıdır. */
export function rsiSeries(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) g += d; else l -= d;
  }
  g /= n; l /= n;
  const val = () => (l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l));
  out[n] = val();
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n;
    l = (l * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = val();
  }
  return out;
}

/** MACD serileri: {macd, signal, hist} — bar hizalı tam diziler; son değerler macd() ile aynıdır. */
export function macdSeries(closes, { fast = 12, slow = 26, signal = 9 } = {}) {
  const ef = emaSeries(closes, fast), es = emaSeries(closes, slow);
  const line = closes.map((_, i) => ef[i] - es[i]);
  const sig = emaSeries(line, signal);
  return { macd: line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

/** Bollinger serileri: {upper, mid, lower} — bar hizalı; son değerler bollinger() ile aynıdır. */
export function bollingerSeries(closes, n = 20, mult = 2) {
  const upper = new Array(closes.length).fill(null);
  const mid = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);
  for (let i = n - 1; i < closes.length; i++) {
    const w = closes.slice(i - n + 1, i + 1);
    const m = w.reduce((s, v) => s + v, 0) / n;
    const sd = Math.sqrt(w.reduce((s, v) => s + (v - m) ** 2, 0) / n);
    mid[i] = m; upper[i] = m + mult * sd; lower[i] = m - mult * sd;
  }
  return { upper, mid, lower };
}

/** ATR serisi (Wilder): bar hizalı; son değer atr() ile birebir aynıdır. */
export function atrSeries(bars, n = 14) {
  const out = new Array(bars.length).fill(null);
  if (bars.length < 2) return out;
  const tr = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1].close;
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - p), Math.abs(b.low - p)));
  }
  const m = Math.min(n, tr.length);
  let a = 0;
  for (let j = 0; j < tr.length; j++) {
    if (j < m) {
      a += tr[j];
      if (j === m - 1) a /= m; // tohum: ilk m TR'nin ortalaması (atr() ile aynı başlangıç)
      out[j + 1] = j === m - 1 ? a : a / (j + 1);
    } else { a = (a * (m - 1) + tr[j]) / m; out[j + 1] = a; }
  }
  return out;
}

/** Geriye dönük getiriler (%): gün(1), hafta(5), ay(20), 3 ay(60) mum önceye göre. */
export function performance(bars) {
  const c = bars.map((b) => b.close), price = c.at(-1);
  const back = (n) => (c.length > n && price != null ? round((price / c[c.length - 1 - n] - 1) * 100) : null);
  return { gunluk: back(1), hafta: back(5), ay: back(20), ucAy: back(60) };
}

const pctDiff = (from, to) => (from && to != null ? round(((to / from) - 1) * 100) : null);

/** Yoruma ve yapay zekâya giden zenginleştirilmiş sayısal özet. */
export function facts(all, opts = {}) {
  const { bars, jump } = cleanTail(all);
  if (bars.length < 5) return null;
  const c = bars.map((b) => b.close), price = last(c), a = atr(bars.slice(-250));
  const back = (n) => (c.length > n ? round((price / c[c.length - 1 - n] - 1) * 100) : null);
  const m = (n) => { const v = sma(c, n); return v == null ? null : round(v); };
  const year = bars.slice(-250), vol = bars.map((b) => b.volume);
  // Hacim eksik, explicit sıfır ve kısmi veri aynı şey değildir. Pozitif
  // örnekleri ortalamaya alırken sıfır/boş barları sıfır hacim gibi saymayız;
  // Coverage ve status alanlarıyla kararın dayanağı AI'a da görünür kalır.
  const recentVol = vol.slice(-20);
  const positiveVol = (values) => values.filter((v) => Number.isFinite(Number(v)) && Number(v) > 0).map(Number);
  const recentPositive = positiveVol(recentVol);
  const priorPositive = positiveVol(vol.slice(0, -1).slice(-20));
  const recentZero = recentVol.filter((v) => v != null && Number(v) === 0).length;
  const recentInvalid = recentVol.filter((v) => v == null || !Number.isFinite(Number(v)) || Number(v) < 0).length;
  const volumeMissing = recentVol.length === 0 || recentPositive.length === 0;
  const volumeZero = recentVol.length > 0 && recentZero === recentVol.length && recentInvalid === 0;
  const volumePartial = !volumeMissing && (recentPositive.length < recentVol.length || priorPositive.length < Math.min(20, Math.max(0, vol.length - 1)));
  const volumeStatus = volumeMissing ? (volumeZero ? 'zero' : 'missing') : volumePartial ? 'partial' : 'ok';
  const averagePositive = (values) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
  const v20 = averagePositive(priorPositive);
  const v5 = averagePositive(positiveVol(vol.slice(0, -1).slice(-5)));
  const st = structure(bars), t = trendLines(bars), r = rsi(c);
  const m20 = m(20), m50 = m(50), m200 = m(200);
  const e20 = bars.length >= 20 ? round(emaSeries(c, 20).at(-1)) : null;
  const e50 = bars.length >= 50 ? round(emaSeries(c, 50).at(-1)) : null;
  const yrLow = Math.min(...year.map((b) => b.low)), yrHigh = Math.max(...year.map((b) => b.high));
  const yrSpan = yrHigh - yrLow;
  const bol = bollinger(c);
  const bolgeler = supportResistance(bars).map((z) => ({
    tur: z.side === 'support' ? 'destek' : 'direnç',
    alt: round(z.low), ust: round(z.high), temas: z.touches,
    mesafeYuzde: pctDiff(price, z.mid),
  }));
  // Ardışık yükseliş / düşüş mum serisi
  let seri = 0, seriYon = null;
  for (let i = c.length - 1; i > 0; i--) {
    const dir = c[i] > c[i - 1] ? 1 : c[i] < c[i - 1] ? -1 : 0;
    if (!dir) break;
    if (seriYon == null) { seriYon = dir; seri = 1; }
    else if (dir === seriYon) seri++;
    else break;
  }
  // Son 6 mumun sıkıştırılmış özeti (fitil / gövde / hacim katı)
  const sonMumlar = bars.slice(-6).map((b, idx, arr) => {
    const rng = b.high - b.low || 1e-9;
    const body = Math.abs(b.close - b.open);
    const i = bars.length - arr.length + idx;
    const prevClose = i > 0 ? bars[i - 1].close : b.open;
    return {
      acilis: round(b.open), yuksek: round(b.high), dusuk: round(b.low), kapanis: round(b.close),
      // B2: mum değişimi önceki kapanışa göredir (degisim.mum1 ve performans.gunluk ile aynı).
      degisimYuzde: pctDiff(prevClose, b.close),
      govdeDegisimYuzde: pctDiff(b.open, b.close),
      ustFitilOran: round((b.high - Math.max(b.open, b.close)) / rng),
      altFitilOran: round((Math.min(b.open, b.close) - b.low) / rng),
      govdeOran: round(body / rng),
      hacimKati: v20 ? round((b.volume ?? 0) / v20) : null,
    };
  });
  // Gelişmiş yapı verileri (analiz.js zaten hesaplıyor; artık AI da görüyor!)
  const fib = bars.length >= 20 ? fibonacci(bars) : null;
  const ch = bars.length >= 30 ? channel(bars) : null;
  const fvg = bars.length >= 20 ? fairValueGaps(bars, { max: 4 }).map((g) => ({ yon: g.up ? 'yukarı' : 'aşağı', alt: round(g.low), ust: round(g.high), mesafeYuzde: pctDiff(price, g.at) })) : [];
  const ob = bars.length >= 25 ? orderBlocks(bars, { perSide: 1 }).map((o) => ({ yon: o.up ? 'alım' : 'satış', alt: round(o.low), ust: round(o.high), mesafeYuzde: pctDiff(price, o.at) })) : [];
  const liq = bars.length >= 25 ? liquidity(bars, { perSide: 1 }).map((l) => ({ tur: l.kind === 'high' ? 'tepe' : 'dip', fiyat: round(l.price), mesafeYuzde: pctDiff(price, l.price) })) : [];
  const plan = bars.length >= 60 ? tradePlan(bars) : null;
  return {
    fiyat: round(price),
    degisim: {
      base: 'prevClose',
      // Kapanış anı: meta.asOf ile birebir aynı (BOR-18). Verilmezse medyan bar aralığına düşer.
      barClosedAt: new Date(Number.isFinite(opts.asOfMs) ? opts.asOfMs : last(bars).time + barSpanMs(bars)).toISOString(),
      mum1: back(1), mum20: back(20), mum60: back(60),
    },
    ortalama: { mum20: m20, mum50: m50, mum200: m200 },
    ema: { ema20: e20, ema50: e50, capraz: e20 != null && e50 != null ? (e20 >= e50 ? 'EMA20 ≥ EMA50 (pozitif)' : 'EMA20 < EMA50 (negatif)') : null },
    ortalamaMesafeYuzde: { mum20: pctDiff(m20, price), mum50: pctDiff(m50, price), mum200: pctDiff(m200, price) },
    rsi14: r == null ? null : Math.round(r),
    macd: macd(c),
    bollinger: bol ? {
      ...bol,
      durum: bol.konum >= 0.80 ? 'üst banda yakın'
        : bol.konum >= 0.60 ? 'üst yarı'
          : bol.konum > 0.40 ? 'orta'
            : bol.konum >= 0.20 ? 'alt yarı' : 'alt banda yakın',
      rejim: bol.genislikYuzde != null && bol.genislikYuzde < 8 ? 'sıkışma' : bol.genislikYuzde > 22 ? 'genişleme' : 'normal',
    } : null,
    performans: performance(bars),
    atr: round(a), atrYuzde: round((a / price) * 100),
    sonMumHacimKati: v20 && Number.isFinite(Number(last(vol))) && Number(last(vol)) > 0 ? round(Number(last(vol)) / v20) : null,
    hacimTrendi: v20 && v5 ? round(v5 / v20) : null,
    volumeMissing,
    volumePartial,
    volumeZero,
    volumeStatus,
    volumeSampleSize: recentPositive.length,
    volumeCoverage: recentVol.length ? recentPositive.length / recentVol.length : 0,
    // `adet` kapanış→kapanış yönünü sayar; `sonYon` son mumun açılış→kapanış yönüdür.
    // BIST günlük mumunda kapanış→kapanış yükselişi ile mum gövdesinin düşüşü aynı anda görülebilir.
    ardisikMum: seri ? {
      yon: seriYon > 0 ? 'yükseliş' : 'düşüş',
      adet: seri,
      sonYon: last(bars).close > last(bars).open ? 'yükseliş' : last(bars).close < last(bars).open ? 'düşüş' : 'yatay',
      olculen: 'kapanis-kapanis',
    } : null,
    aralik: {
      enDusuk: round(yrLow), enYuksek: round(yrHigh), mumSayisi: year.length,
      konumYuzde: yrSpan > 0 ? Math.round(((price - yrLow) / yrSpan) * 100) : 50,
      zirvedenYuzde: pctDiff(yrHigh, price), diptenYuzde: pctDiff(yrLow, price),
    },
    yapi: {
      yon: st.trend, sonTepe: st.lastHigh && round(st.lastHigh), sonDip: st.lastLow && round(st.lastLow), kirilim: st.broke,
      status: st.status ?? 'ok', pivotCount: st.pivotCount ?? 0,
      ...(st.reason ? { reason: st.reason } : {}),
    },
    bolgeler,
    // BOR-20: trend çizgisi bandı fiyatın %0,15'inden darsa yatay seviye olarak anlamsızdır → gecerli:false.
    trendCizgisi: trendBand(t.support, t.resistance, price),
    kanal: ch ? { egim: ch.slope > 0 ? 'yükselen' : 'alçalan', alt: round(ch.lower), ust: round(ch.upper) } : null,
    fibonacci: fib ? {
      yon: fib.up ? 'yükseliş' : 'düşüş', baslangic: round(fib.start.price), bitis: round(fib.end.price),
      seviyeler: Object.fromEntries(Object.entries(fib.levels).map(([k, v]) => [k, round(v)])),
    } : null,
    formasyonlar: patterns(bars).map((p) => ({ ad: p.name, durum: p.state, seviye: p.level == null ? null : round(p.level), alt: p.low && round(p.low), ust: p.high && round(p.high) })),
    ...(fvg.length ? { bosluklarFVG: fvg } : {}),
    ...(ob.length ? { orderBloklar: ob } : {}),
    ...(liq.length ? { likidite: liq } : {}),
    ...(plan?.ok ? {
      islemSenaryosu: {
        yon: plan.direction,                                   // BOR-32: long | short açıkça döner
        giris: round(plan.entry), stop: round(plan.stop), hedef: round(plan.target),
        riskOdul: round(plan.rr), riskOdulHedef: plan.rr >= 2 ? round(plan.rr) : 2,
        stopKaynak: plan.stopFrom, hedefKaynak: plan.targetFrom,
        invalidation: round(plan.stop),                        // stop'un kırılması planı geçersizleştirir
        illustrative: true,
      },
    } : plan ? { islemSenaryosuNotu: plan.reason } : {}),
    sonMumlar,
    veriUyarisi: jump ? `Veride %${jump.pct} sıçrama var (bölünme veya bedelsiz olabilir), öncesi hesaba katılmadı.` : null,
  };
}

/** Küçük grafik (sparkline) yolu: kapanışlar -> SVG polyline nokta dizisi ("x,y x,y ..."). */
export function sparkPath(values, width = 72, height = 26, pad = 2) {
  const v = values.filter((x) => x != null && Number.isFinite(x));
  if (v.length < 2) return '';
  const min = Math.min(...v), max = Math.max(...v), range = max - min || 1;
  const stepX = (width - pad * 2) / (v.length - 1);
  return v.map((x, i) => `${(pad + i * stepX).toFixed(1)},${(height - pad - ((x - min) / range) * (height - pad * 2)).toFixed(1)}`).join(' ');
}
