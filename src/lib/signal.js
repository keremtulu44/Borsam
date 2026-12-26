// v7.6 — Güvenli sinyal kural dili + geçmiş test istatistiği (eval YOK, kendi parserımız).
// Ajan kuralı ifade veya hazır şablonla yazar; araç tetiklerin ileriye dönük
// istatistiğini (win%, getiri, MFE/MAE) hesaplar. Aynı seri fonksiyonları tek-motordan gelir.
import {
  emaSeries, smaSeries, rsiSeries, macdSeries, bollingerSeries, atrSeries, round,
} from './analysis.js';

export const SIGNAL_VARIABLES = [
  'close', 'volume',
  'ema20', 'ema50', 'ema200', 'sma20', 'sma50',
  'rsi14', 'macd', 'macdSignal', 'macdHist',
  'bbUpper', 'bbMid', 'bbLower', 'atr14',
];

export const SIGNAL_TEMPLATES = {
  ema_cross_up: 'cross(ema20, ema50)',
  ema_cross_down: 'crossDown(ema20, ema50)',
  rsi_oversold_bounce: 'cross(rsi14, 30)',
  rsi_overbought_fade: 'crossDown(rsi14, 70)',
  rsi_oversold: 'rsi14 < 30',
  rsi_overbought: 'rsi14 > 70',
  macd_cross_up: 'cross(macd, macdSignal)',
  macd_cross_down: 'crossDown(macd, macdSignal)',
  bb_breakout_up: 'cross(close, bbUpper)',
  bb_breakdown: 'crossDown(close, bbLower)',
  close_above_ema200: 'cross(close, ema200)',
  close_below_ema200: 'crossDown(close, ema200)',
};

/** Barlardan sinyal değişken serilerini kurar (bar hizalı diziler; yetersiz veride null). */
export function buildSeries(bars) {
  const closes = bars.map((b) => b.close);
  const bb = bollingerSeries(closes, 20, 2);
  const mc = macdSeries(closes, { fast: 12, slow: 26, signal: 9 });
  return {
    close: closes,
    volume: bars.map((b) => b.volume ?? 0),
    ema20: emaSeries(closes, 20),
    ema50: emaSeries(closes, 50),
    ema200: emaSeries(closes, 200),
    sma20: smaSeries(closes, 20),
    sma50: smaSeries(closes, 50),
    rsi14: rsiSeries(closes, 14),
    macd: mc.macd,
    macdSignal: mc.signal,
    macdHist: mc.hist,
    bbUpper: bb.upper,
    bbMid: bb.mid,
    bbLower: bb.lower,
    atr14: atrSeries(bars, 14),
  };
}

// ------------------------------------------------------------------ tokenizer
function tokenize(src) {
  const s = String(src ?? '');
  const toks = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\n') { i++; continue; }
    if (c === '(') { toks.push({ t: 'lp' }); i++; continue; }
    if (c === ')') { toks.push({ t: 'rp' }); i++; continue; }
    if (c === ',') { toks.push({ t: 'comma' }); i++; continue; }
    if (c === '>' || c === '<' || c === '=' || c === '!') {
      const two = s.slice(i, i + 2);
      if (['>=', '<=', '==', '!='].includes(two)) { toks.push({ t: 'op', v: two }); i += 2; }
      else if (c === '>' || c === '<') { toks.push({ t: 'op', v: c }); i++; }
      else throw new Error(`Geçersiz operatör: "${c}" (== veya != kullanın).`);
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] ?? '')) || (c === '-' && /[0-9]/.test(s[i + 1] ?? ''))) {
      const m = /^-?\d*\.?\d+/.exec(s.slice(i));
      toks.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      const w = m[0];
      const up = w.toUpperCase();
      if (up === 'AND') toks.push({ t: 'and' });
      else if (up === 'OR') toks.push({ t: 'or' });
      else if (up === 'NOT') toks.push({ t: 'not' });
      else toks.push({ t: 'ident', v: w });
      i += w.length; continue;
    }
    throw new Error(`Beklenmeyen karakter: "${c}".`);
  }
  toks.push({ t: 'eof' });
  return toks;
}

// ------------------------------------------------------------------ parser
// expr := orExpr ; or := and (OR and)* ; and := unary (AND unary)*
// unary := NOT unary | atom ; atom := '(' expr ')' | cross/crossDown '(' opnd ',' opnd ')' | opnd OP opnd
// operand := NUMBER | IDENT(değişken)
export function parseRule(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (t, what) => {
    if (peek().t !== t) throw new Error(`Beklenen ${what}; bulunan: ${describe(peek())}.`);
    return next();
  };
  const describe = (tk) => (tk.t === 'eof' ? 'ifade sonu' : JSON.stringify(tk.v ?? tk.t));

  function parseOperand() {
    const tk = peek();
    if (tk.t === 'num') { next(); return { kind: 'num', v: tk.v }; }
    if (tk.t === 'ident') {
      next();
      if (!SIGNAL_VARIABLES.includes(tk.v)) {
        throw new Error(`Bilinmeyen değişken: "${tk.v}". İzinliler: ${SIGNAL_VARIABLES.join(', ')}.`);
      }
      return { kind: 'var', v: tk.v };
    }
    throw new Error(`Değer bekleniyor (sayı veya değişken); bulunan: ${describe(tk)}.`);
  }

  function parseAtom() {
    const tk = peek();
    if (tk.t === 'lp') {
      next();
      const e = parseExpr();
      expect('rp', '")"');
      return e;
    }
    if (tk.t === 'ident' && (tk.v === 'cross' || tk.v === 'crossDown')) {
      const fn = tk.v; next();
      expect('lp', '"("');
      const a = parseOperand();
      expect('comma', '","');
      const b = parseOperand();
      expect('rp', '")"');
      return { kind: fn, a, b };
    }
    const a = parseOperand();
    const op = expect('op', 'karşılaştırma operatörü (>, <, >=, <=, ==, !=)');
    const b = parseOperand();
    return { kind: 'cmp', op: op.v, a, b };
  }

  function parseUnary() {
    if (peek().t === 'not') { next(); return { kind: 'not', e: parseUnary() }; }
    return parseAtom();
  }
  function parseAnd() {
    let l = parseUnary();
    while (peek().t === 'and') { next(); l = { kind: 'and', l, r: parseUnary() }; }
    return l;
  }
  function parseOr() {
    let l = parseAnd();
    while (peek().t === 'or') { next(); l = { kind: 'or', l, r: parseAnd() }; }
    return l;
  }
  function parseExpr() { return parseOr(); }

  if (peek().t === 'eof') throw new Error('Kural boş; bir ifade veya şablon adı verin.');
  const ast = parseExpr();
  if (peek().t !== 'eof') throw new Error(`İfadenin sonunda beklenmeyen parça: ${describe(peek())}.`);
  return ast;
}

// ------------------------------------------------------------------ evaluate
const at = (operand, series, i) => (operand.kind === 'num' ? operand.v : (series[operand.v]?.[i] ?? null));

export function evaluateRule(ast, series, n) {
  const out = new Array(n).fill(false);
  const ev = (node, i) => {
    switch (node?.kind) {
      case 'and': return ev(node.l, i) && ev(node.r, i);
      case 'or': return ev(node.l, i) || ev(node.r, i);
      case 'not': return !ev(node.e, i);
      case 'cmp': {
        const a = at(node.a, series, i), b = at(node.b, series, i);
        if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return false;
        if (node.op === '>') return a > b;
        if (node.op === '<') return a < b;
        if (node.op === '>=') return a >= b;
        if (node.op === '<=') return a <= b;
        if (node.op === '==') return a === b;
        if (node.op === '!=') return a !== b;
        return false;
      }
      case 'cross': {
        if (i < 1) return false;
        const a1 = at(node.a, series, i - 1), b1 = at(node.b, series, i - 1);
        const a0 = at(node.a, series, i), b0 = at(node.b, series, i);
        return [a1, b1, a0, b0].every((v) => v != null && Number.isFinite(v)) && a1 <= b1 && a0 > b0;
      }
      case 'crossDown': {
        if (i < 1) return false;
        const a1 = at(node.a, series, i - 1), b1 = at(node.b, series, i - 1);
        const a0 = at(node.a, series, i), b0 = at(node.b, series, i);
        return [a1, b1, a0, b0].every((v) => v != null && Number.isFinite(v)) && a1 >= b1 && a0 < b0;
      }
      default: return false;
    }
  };
  for (let i = 0; i < n; i++) out[i] = ev(ast, i);
  return out;
}

/**
 * Kuralı geçmişte test eder. `rule` hazır şablon adı veya ifade olabilir.
 * İstatistik UYGUDA DEĞİL yalnızca ileri getiride dürüsttür: tetik barının
 * kapanışından `horizonBars` bar sonrasına % getiri; yön long/short çevrimi yapar.
 */
export function runSignalTest(bars, { rule, horizonBars = 10, direction = 'long' } = {}) {
  const ruleStr = String(rule ?? '').trim();
  if (!ruleStr) throw new Error('rule gerekli (şablon adı veya ifade).');
  const template = SIGNAL_TEMPLATES[ruleStr] ?? null;
  const expression = template ?? ruleStr;
  const ast = parseRule(expression);
  const H = Math.min(120, Math.max(1, Math.round(Number(horizonBars) || 10)));
  const sign = direction === 'short' ? -1 : 1;
  const series = buildSeries(bars);
  const trig = evaluateRule(ast, series, bars.length);
  const rets = [], mfes = [], maes = [], samples = [];
  for (let i = 0; i < bars.length; i++) {
    if (!trig[i] || i + H >= bars.length) continue;
    const entry = bars[i].close;
    if (!(entry > 0)) continue;
    const fwd = (bars[i + H].close / entry - 1) * 100 * sign;
    let mfe = -Infinity, mae = Infinity;
    for (let j = i + 1; j <= i + H; j++) {
      const hi = (bars[j].high / entry - 1) * 100 * sign;
      const lo = (bars[j].low / entry - 1) * 100 * sign;
      if (hi > mfe) mfe = hi;
      if (lo < mae) mae = lo;
    }
    rets.push(fwd); mfes.push(mfe); maes.push(mae);
    if (samples.length < 20) {
      samples.push({
        barIndex: i,
        time: new Date(bars[i].time).toISOString(),
        close: round(entry),
        forwardPct: round(fwd),
      });
    }
  }
  const n = rets.length;
  const avg = (xs) => (xs.length ? round(xs.reduce((s, v) => s + v, 0) / xs.length) : null);
  const sorted = [...rets].sort((a, b) => a - b);
  const median = n ? round(sorted[Math.floor(n / 2)]) : null;
  const grossWin = rets.filter((v) => v > 0).reduce((s, v) => s + v, 0);
  const grossLoss = Math.abs(rets.filter((v) => v < 0).reduce((s, v) => s + v, 0));
  return {
    rule: ruleStr,
    template,
    expression,
    direction: direction === 'short' ? 'short' : 'long',
    horizonBars: H,
    barsUsed: bars.length,
    firstBarTime: bars.length ? new Date(bars[0].time).toISOString() : null,
    lastBarTime: bars.length ? new Date(bars.at(-1).time).toISOString() : null,
    trades: n,
    winRatePct: n ? round((rets.filter((v) => v > 0).length / n) * 100) : null,
    avgReturnPct: avg(rets),
    medianReturnPct: median,
    profitFactor: grossLoss > 0 ? round(grossWin / grossLoss) : null,
    bestPct: n ? round(Math.max(...rets)) : null,
    worstPct: n ? round(Math.min(...rets)) : null,
    avgMfePct: avg(mfes),
    avgMaePct: avg(maes),
    samples,
    note: n === 0
      ? 'Bu pencerede tetiklenen örnek yok (veya ufuk son bara taşıyor); kuralı genişletin ya da derin veri isteyin.'
      : 'İstatistik kapanıştan kapanışa % getiridir; komisyon/slippage içermez, geçmiş gelecekteki sonucu garanti etmez.',
  };
}

/** Gösterge serisinin son değer etrafında fiyatla uyumsuzluk (divergence) özeti. */
export function divergenceOf(bars, values) {
  const n = bars.length;
  const from = Math.max(0, n - 160);
  const highs = [], lows = [];
  for (let i = from + 1; i < n - 1; i++) {
    const c = bars[i].close;
    if (c >= bars[i - 1].close && c >= bars[i + 1].close) highs.push(i);
    if (c <= bars[i - 1].close && c <= bars[i + 1].close) lows.push(i);
  }
  const last2 = (xs) => (xs.length >= 2 ? [xs.at(-2), xs.at(-1)] : null);
  const h2 = last2(highs), l2 = last2(lows);
  const pair = (idxs) => {
    if (!idxs) return null;
    const [a, b] = idxs;
    const va = values[a], vb = values[b];
    if (va == null || vb == null) return null;
    return { priceUp: bars[b].close > bars[a].close, indDown: vb < va, priceDown: bars[b].close < bars[a].close, indUp: vb > va };
  };
  const hp = pair(h2), lp = pair(l2);
  return {
    bearishAtHighs: hp ? (hp.priceUp && hp.indDown) : null,
    bullishAtLows: lp ? (lp.priceDown && lp.indUp) : null,
    basis: 'son 160 barda son iki salın çukur/tepe karşılaştırması (w=3 pivot)',
  };
}

/** İki nokta arası ölçüm: % değişim, bar sayısı, ATR katı. */
export function measureMove(bars, { from, to } = {}) {
  const resolve = (spec, label) => {
    if (!spec || typeof spec !== 'object') throw new Error(`${label} noktası gerekli: {bar, price?} veya {time, price?}.`);
    let idx = null;
    const barVal = spec.bar ?? spec.index ?? spec.barIndex;
    if (barVal != null) {
      const bi = Number(barVal);
      if (!Number.isInteger(bi) || bi < 0 || bi >= bars.length) {
        throw new Error(`${label}.bar ${bars.length ? `0..${bars.length - 1}` : 'aralığı'} dışında: ${barVal}.`);
      }
      idx = bi;
    } else if (spec.time != null) {
      const t = typeof spec.time === 'number' ? spec.time : Date.parse(spec.time);
      if (!Number.isFinite(t)) throw new Error(`${label}.time geçersiz.`);
      idx = 0;
      for (let i = 0; i < bars.length; i++) { if (bars[i].time <= t) idx = i; else break; }
    } else {
      throw new Error(`${label} için bar veya time verin.`);
    }
    const price = spec.price != null ? Number(spec.price) : bars[idx].close;
    if (!(price > 0)) throw new Error(`${label}.price pozitif olmalı.`);
    return { barIndex: idx, time: new Date(bars[idx].time).toISOString(), price: round(price) };
  };
  const a = resolve(from, 'from');
  const b = resolve(to, 'to');
  const atrArr = atrSeries(bars, 14);
  const atrAtFrom = atrArr[a.barIndex] ?? null;
  const distPct = round((b.price / a.price - 1) * 100);
  const barsBetween = Math.abs(b.barIndex - a.barIndex);
  return {
    from: a,
    to: b,
    distancePct: distPct,
    direction: distPct > 0 ? 'up' : distPct < 0 ? 'down' : 'flat',
    barsBetween,
    avgPctPerBar: barsBetween > 0 ? round(distPct / barsBetween) : null,
    atr14AtFrom: atrAtFrom != null ? round(atrAtFrom) : null,
    atrMultiple: atrAtFrom ? round(Math.abs(b.price - a.price) / atrAtFrom) : null,
  };
}

/** TF'ler arası bölge kesişimleri: çakışan fiyat aralıklarını kümeler. */
export function confluenceClusters(zonesByTf = []) {
  const flat = [];
  for (const g of zonesByTf) {
    for (const z of g?.zones ?? []) {
      const low = Number(z.low), high = Number(z.high);
      if (!Number.isFinite(low) || !Number.isFinite(high) || !(high > low)) continue;
      flat.push({ tf: g.tf, side: z.side ?? null, low, high, zoneId: z.zoneId ?? null, touches: z.touches ?? null });
    }
  }
  flat.sort((x, y) => x.low - y.low || x.high - y.high);
  const clusters = [];
  for (const z of flat) {
    const cur = clusters.at(-1);
    if (cur && z.low <= cur.high) {
      cur.high = Math.max(cur.high, z.high);
      cur.low = Math.min(cur.low, z.low);
      cur.members.push(z);
    } else {
      clusters.push({ low: z.low, high: z.high, members: [z] });
    }
  }
  const out = clusters.map((c) => {
    const tfs = [...new Set(c.members.map((m) => m.tf))];
    const touchSum = c.members.reduce((s, m) => s + (Number(m.touches) || 0), 0);
    return {
      low: round(c.low),
      high: round(c.high),
      tfCount: tfs.length,
      timeframes: tfs,
      memberCount: c.members.length,
      touchesSum: touchSum,
      sides: [...new Set(c.members.map((m) => m.side).filter(Boolean))],
      members: c.members.map((m) => ({ tf: m.tf, zoneId: m.zoneId, side: m.side, low: round(m.low), high: round(m.high), touches: m.touches })),
    };
  });
  out.sort((a, b) => b.tfCount - a.tfCount || b.memberCount - a.memberCount || b.touchesSum - a.touchesSum);
  return out;
}
