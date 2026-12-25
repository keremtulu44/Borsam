// Cloudflare Workers uyumlu piyasa verisi + BIST 30 / BIST 50 tarayıcı.
// Doğrudan Yahoo Finance'a çıkar; edge IP engellenirse otomatik olarak bağlı telefondan (proxy_yahoo) çeker.
import { ALL_ASSETS, findAsset, trPlain, ONS_GRAM } from './lib/assets.js';
import {
  cleanTail, isSyntheticBar, barSpanMs, rsi, emaSeries, bollinger, performance, sma,
  structure, supportResistance, round,
} from './lib/analysis.js';
import { scorecard } from './lib/scorecard.js';

export const BIST30 = [
  'AKBNK', 'ALARK', 'ARCLK', 'ASELS', 'ASTOR', 'BIMAS', 'BRSAN', 'EKGYO', 'ENKAI', 'EREGL',
  'FROTO', 'GARAN', 'GUBRF', 'HEKTS', 'ISCTR', 'KCHOL', 'KONTR', 'KRDMD', 'MGROS', 'OYAKC',
  'PETKM', 'PGSUS', 'SAHOL', 'SASA', 'SISE', 'TCELL', 'THYAO', 'TOASO', 'TUPRS', 'YKBNK',
];

export const BIST50 = [
  ...BIST30,
  'AEFES', 'AKSEN', 'ANSGR', 'CCOLA', 'CIMSA', 'DOAS', 'DOHOL', 'ENJSA', 'EUPWR', 'HALKB',
  'MAVI', 'MIATK', 'ODAS', 'OTKAR', 'SOKM', 'TAVHL', 'TKFEN', 'TSKB', 'TTKOM', 'ULKER',
];

export const UNIVERSES = {
  bist30: { id: 'bist30', label: 'BIST 30', codes: BIST30 },
  bist50: { id: 'bist50', label: 'BIST 50', codes: BIST50 },
};

// Tüm analiz uçları (get_full_analysis, get_scorecard, scan_bist) aynı mum penceresini kullanır;
// aksi halde aynı varlık için farklı skor / EMA / temas sayısı üretilir (H-02, H-03, H-08).
export const ANALYSIS_LIMIT = 220;

const MIN = 60_000, DAY = 86_400_000, TRT = 3 * 3600_000, OPEN = 9.5 * 3600_000;
const FRAMES = {
  1: ['1m', MIN, 6], 5: ['5m', 5 * MIN, 59], 15: ['15m', 15 * MIN, 59], 30: ['30m', 30 * MIN, 59],
  60: ['60m', 60 * MIN, 729], 120: ['60m', 120 * MIN, 729], 240: ['60m', 240 * MIN, 729],
  D: ['1d', DAY, 36500], W: ['1wk', 7 * DAY, 36500], M: ['1mo', 30 * DAY, 36500],
};

/**
 * v7.3.0: hem kanonik (15, 60, 240, D, W, M) hem kısa yazım (15m, 1h, 4h, 1d, 1w, 1M, 15dk, 1sa) kabul edilir.
 * `resolveTf` geçersiz girişte null döner (sıkı doğrulama); `normTf` geriye dönük uyum için 'D'ye düşer.
 */
export function resolveTf(tf) {
  const raw = String(tf ?? '').trim();
  if (!raw) return null;
  const up = raw.toUpperCase().replace(/\s+/g, '');
  if (FRAMES[up]) return up;
  const lowerM = /^(\d+)m$/.exec(raw.replace(/\s+/g, ''));   // küçük m = dakika
  if (lowerM) return FRAMES[lowerM[1]] ? lowerM[1] : null;
  const m = /^(\d+)(DK|M|H|SA|S|D|G|W|HA)$/.exec(up);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2];
    if (unit === 'DK' || unit === 'M') {
      if (unit === 'M' && n === 1) return 'M';
      return FRAMES[String(n)] ? String(n) : null;
    }
    if (unit === 'H' || unit === 'SA' || unit === 'S') {
      const v = String(n * 60);
      return FRAMES[v] ? v : null;
    }
    if (unit === 'D' || unit === 'G') return n === 1 ? 'D' : null;
    if (unit === 'W' || unit === 'HA') return n === 1 ? 'W' : null;
  }
  return null;
}

export const normTf = (tf = 'D') => resolveTf(tf) ?? 'D';

const dayStart = (t) => Math.floor((t + TRT) / DAY) * DAY - TRT;
function bucketBist(t, tf) {
  const d = dayStart(t);
  if (tf === 'D') return d + OPEN;
  if (tf === 'W') return d - ((new Date(d + TRT).getUTCDay() + 6) % 7) * DAY + OPEN;
  if (tf === 'M') { const x = new Date(d + TRT); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1) - TRT + OPEN; }
  const span = FRAMES[tf][1], base = d + (span >= 60 * MIN ? OPEN : 0);
  return base + Math.floor((t - base) / span) * span;
}
function bucketGlobal(t, tf) {
  if (tf === 'D') return Math.floor(t / DAY) * DAY;
  if (tf === 'W') { const d = Math.floor(t / DAY) * DAY; return d - ((new Date(d).getUTCDay() + 6) % 7) * DAY; }
  if (tf === 'M') { const x = new Date(t); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1); }
  const span = FRAMES[tf][1];
  return Math.floor(t / span) * span;
}

const cents = (x) => (x == null ? null : Math.round(x * 100) / 100);
function toBars(json, tf, isBist) {
  const r = json?.chart?.result?.[0], q = r?.indicators?.quote?.[0];
  if (!r?.timestamp || !q) return [];
  const map = new Map();
  const bk = isBist ? bucketBist : bucketGlobal;
  r.timestamp.forEach((s, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i], v = q.volume?.[i] ?? 0;
    if (c == null || o == null || h == null || l == null) return;
    const time = bk(s * 1000, tf), p = map.get(time);
    const rr = isBist ? cents : (x) => x;
    if (!p) map.set(time, { time, open: rr(o), high: rr(Math.max(o, h, l, c)), low: rr(Math.min(o, h, l, c)), close: rr(c), volume: v });
    else { p.high = rr(Math.max(p.high, h, c)); p.low = rr(Math.min(p.low, l, c)); p.close = rr(c); p.volume += v; }
  });
  return [...map.values()].sort((a, b) => a.time - b.time).map((b) => (
    isSyntheticBar(b) ? { ...b, synthetic: true } : b
  ));
}

/** Mum kapanış anı (bar açılışı + zaman dilimi genişliği). C2: asOf son KAPANMIŞ bar kapanışıdır. */
export const barCloseAt = (time, tf = 'D') => time + (FRAMES[normTf(tf)]?.[1] ?? DAY);

/** Son kapanmış (yer tutucu olmayan ve kapanış zamanı gelmiş) barlar. */
export function closedBars(bars, tf = 'D', now = Date.now()) {
  const real = bars.filter((b) => !isSyntheticBar(b));
  const done = real.filter((b) => barCloseAt(b.time, tf) <= now);
  return done.length >= 20 ? done : real;
}

/**
 * v7.3.0 (P0) — Son gerçek bar + canlı mı? BIST günlük barları 09:30 TRT'de açılır; kapanışı ertesi gün
 * 09:30 olduğu için `closedBars` işlem saatinde bugünün barını HER ZAMAN eliyordu (quote 7 saat bayat).
 * Artık quote/candles aynı seriden ve canlı bar dahil okunur.
 */
export function liveBarOf(bars = [], tf = 'D', now = Date.now()) {
  const real = bars.filter((b) => !isSyntheticBar(b));
  const last = real.at(-1) ?? null;
  if (!last) return null;
  const barClosedAt = barCloseAt(last.time, tf);
  return { bar: last, live: barClosedAt > now, barClosedAt, spanMs: barClosedAt - last.time };
}

/** BIST seans açılış/kapanış anları (TRT 10:00–18:10); diğer piyasalarda gün sınırı. */
export function sessionWindow(barTime, isBist = true) {
  const d = dayStart(barTime);
  if (!isBist) return { sessionOpen: new Date(d).toISOString(), sessionClose: new Date(d + DAY).toISOString() };
  return {
    sessionOpen: new Date(d + 10 * 3600_000).toISOString(),     // 10:00 TRT
    sessionClose: new Date(d + 18 * 3600_000 + 10 * 60_000).toISOString(), // 18:10 TRT
  };
}

/** Tüm analiz/fiyat yanıtlarında ortak meta zarfı (D1 + C1/C2/C3). */
export function seriesMeta(bars = [], opts = {}) {
  const tf = normTf(opts.tf ?? 'D');
  const clean = opts.clean ?? cleanTail(bars);
  const used = clean.bars;
  const last = used.at(-1);
  const span = used.length > 1 ? barSpanMs(used) : (FRAMES[tf]?.[1] ?? DAY);
  const closedAt = last ? last.time + span : null;
  const sc = opts.scorecard ?? null;
  const volumeMissing = sc ? sc.dataQuality === 'volume_missing' : (used.length > 0 && used.slice(-20).every((b) => !(b.volume ?? 0)));
  return {
    source: 'Yahoo Finance (Cloudflare Worker)',
    delayed: true,
    timezone: 'Europe/Istanbul',
    scoringProfile: 'full-v1',
    seriesLimit: opts.seriesLimit ?? ANALYSIS_LIMIT,
    barCount: used.length,
    fetchedAt: new Date().toISOString(),
    asOf: closedAt ? new Date(closedAt).toISOString() : null,
    lastBarClosedAt: closedAt ? new Date(closedAt).toISOString() : null,
    ...(last ? sessionWindow(last.time, opts.isBist !== false) : {}),
    syntheticBarsExcluded: clean.syntheticBarsExcluded ?? 0,
    cleanTailApplied: Boolean(clean.cleanTailApplied),
    ...(volumeMissing ? { dataQuality: 'volume_missing' } : { dataQuality: 'ok' }),
    disclaimer: 'Veriler gecikmelidir; yatırım tavsiyesi değildir.',
    ...(opts.extra ?? {}),
  };
}

function gramFrom(onsBars, fxBars) {
  const fxBy = new Map(fxBars.map((b) => [b.time, b.close]));
  const fxSorted = [...fxBy.entries()].sort((a, b) => a[0] - b[0]);
  let fi = 0, lastFx = fxSorted[0]?.[1];
  if (!lastFx) return [];
  const out = [];
  for (const b of onsBars) {
    while (fi < fxSorted.length && fxSorted[fi][0] <= b.time) lastFx = fxSorted[fi++][1];
    const k = lastFx / ONS_GRAM;
    out.push({
      time: b.time, open: cents(b.open * k), high: cents(b.high * k),
      low: cents(b.low * k), close: cents(b.close * k), volume: b.volume ?? 0,
    });
  }
  return out;
}

const cache = new Map();
const CACHE_TTL = 45_000;
const CACHE_MAX = 200;
// Yalnızca Yahoo chart uç noktası ve bilinen sorgu parametreleri (path traversal / query injection / SSRF engeli).
const YAHOO_PATH_RE = /^\/v8\/finance\/chart\/[A-Za-z0-9._=%~-]+\?interval=(1m|5m|15m|30m|60m|1d|1wk|1mo)&period1=\d{1,12}&period2=\d{1,12}&includePrePost=false$/;

export function validateYahooPath(path) {
  return typeof path === 'string' && YAHOO_PATH_RE.test(path)
    && !path.includes('..') && !path.includes('//') && !path.includes('\\') && !path.includes('@');
}

function cacheSet(key, value) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

async function fetchYahooJson(path, phoneCall = null) {
  if (!validateYahooPath(path)) throw new Error('Geçersiz Yahoo Finance yolu.');
  const url = `https://query1.finance.yahoo.com${path}`;
  const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
  try {
    const res = await fetch(url, { headers: { 'User-Agent': ua, Accept: 'application/json' } });
    if (res.ok) return await res.json();
    throw new Error(`Yahoo HTTP ${res.status}`);
  } catch (err) {
    // Bulut edge IP engellenirse bağlı telefon köprüsü üzerinden dene!
    if (typeof phoneCall === 'function') {
      try {
        const res = await phoneCall('proxy_yahoo', { path }, 12_000);
        if (res?.chart) return res;
      } catch { /* fallback başarısız */ }
    }
    throw err;
  }
}

export async function getBars(query, tf = 'D', limit = 180, { phoneCall = null, fetchFn = null } = {}) {
  const asset = typeof query === 'object' ? query : findAsset(query);
  if (!asset) throw new Error(`Varlık bulunamadı: ${query}`);
  const f = normTf(tf);
  const lim = Math.min(800, Math.max(30, Number(limit) || 180));
  const cKey = `${asset.id}:${f}:${lim}`;
  const hit = cache.get(cKey);
  if (hit && Date.now() - hit.at < CACHE_TTL && !fetchFn) return { asset, tf: f, bars: hit.bars };

  const [interval, span, days] = FRAMES[f];
  const now = Date.now();
  const oldest = days > 5000 ? Date.UTC(2000, 0, 1) : now - days * DAY;
  const stretch = f === 'D' ? 1.6 : f === 'W' || f === 'M' ? 1.25 : 2.5;
  const from = Math.max(oldest, now - lim * span * stretch - 4 * DAY);
  const to = now + MIN;
  const mkPath = (sym) => `/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&period1=${Math.floor(from / 1000)}&period2=${Math.ceil(to / 1000)}&includePrePost=false`;
  const grab = fetchFn ?? ((p) => fetchYahooJson(p, phoneCall));

  let bars = [];
  if (asset.synthetic === 'gram') {
    const [ons, fx] = await Promise.all([grab(mkPath('GC=F')), grab(mkPath('USDTRY=X'))]);
    bars = gramFrom(toBars(ons, f, false), toBars(fx, f, false));
  } else {
    const json = await grab(mkPath(asset.yahoo));
    bars = toBars(json, f, asset.market === 'BIST');
  }
  const finalBars = bars.slice(-lim);
  if (!fetchFn && finalBars.length) cacheSet(cKey, { at: Date.now(), bars: finalBars });
  return { asset, tf: f, bars: finalBars };
}

export async function getQuote(query, opts = {}) {
  // v7.3.0 (P0): quote ve candles AYNI seriden okur (aynı limit, aynı cache anahtarı).
  const { asset, bars } = await getBars(query, 'D', ANALYSIS_LIMIT, opts);
  const now = Date.now();
  const live = liveBarOf(bars, 'D', now);
  if (!live) throw new Error(`Fiyat alınamadı: ${asset.code}`);
  const lastBar = live.bar;
  const real = bars.filter((b) => !isSyntheticBar(b));
  const prevBar = real.at(-2) ?? lastBar;
  const closed = closedBars(bars, 'D', now);
  const closedLast = closed.at(-1) ?? lastBar;
  const closedPrev = closed.at(-2) ?? closedLast;
  const change = prevBar.close > 0 ? round(((lastBar.close / prevBar.close) - 1) * 100) : 0;
  const closedChange = closedPrev.close > 0 ? round(((closedLast.close / closedPrev.close) - 1) * 100) : 0;
  const clean = cleanTail(closed);
  const sc = scorecard(clean.bars);
  const asOf = new Date(lastBar.time).toISOString();
  const lastBarClosedAt = new Date(live.barClosedAt).toISOString();
  const meta = seriesMeta(bars, {
    tf: 'D', clean, scorecard: sc, isBist: asset.market === 'BIST',
    seriesLimit: ANALYSIS_LIMIT,
    extra: {
      base: 'prevClose',
      live: live.live,
      asOf,
      lastBarClosedAt,
      barClosedAt: lastBarClosedAt,
      quoteSeries: `daily-${ANALYSIS_LIMIT}`,
      syntheticExcludedTotal: bars.filter(isSyntheticBar).length,
    },
  });
  return {
    id: asset.id,
    code: asset.code,
    name: asset.name,
    market: asset.market,
    currency: asset.currency,
    price: round(lastBar.close),
    prevClose: round(prevBar.close),
    changePct: change,
    high: round(lastBar.high),
    low: round(lastBar.low),
    volume: lastBar.volume ?? 0,
    open: round(lastBar.open),
    asOf,
    live: live.live,
    lastBarTime: asOf,
    lastBarClosedAt,
    barsAvailable: real.length,
    // Kapanmış seriden gelen referans (analiz uçlarıyla birebir aynı): bayatlık iddiası yerine açık alan.
    closedPrice: round(closedLast.close),
    closedAsOf: new Date(closedLast.time).toISOString(),
    closedChangePct: closedChange,
    // Geriye dönük uyumluluk: `time` artık son barın açılış anı (eskiden ertesi günün kapanışıydı).
    time: asOf,
    base: 'prevClose',
    barClosedAt: lastBarClosedAt,
    meta,
    ...(meta.dataQuality === 'volume_missing' ? { dataQuality: 'volume_missing' } : {}),
  };
}

export function searchAssets(query, limit = 20) {
  const q = trPlain(query ?? '').trim();
  const lim = Math.min(60, Math.max(1, Number(limit) || 20));
  if (!q) return ALL_ASSETS.slice(0, lim).map(({ id, code, name, market, kind, currency }) => ({ id, code, name, market, kind, currency }));
  const starts = ALL_ASSETS.filter((a) => trPlain(a.code).startsWith(q));
  const rest = ALL_ASSETS.filter((a) => !trPlain(a.code).startsWith(q) && (trPlain(a.name).includes(q) || trPlain(a.id).includes(q)));
  return [...starts, ...rest].slice(0, lim).map(({ id, code, name, market, kind, currency }) => ({ id, code, name, market, kind, currency }));
}

export function computeScanRow(code, allBars) {
  const asset = findAsset(`BIST:${code}`);
  if (!asset || !Array.isArray(allBars) || allBars.length < 30) return null;
  const { bars } = cleanTail(closedBars(allBars, 'D'));
  if (bars.length < 25) return null;
  const closes = bars.map((b) => b.close);
  // v7.3.0 (P0): göstergeler kapanmış seriden, FİYAT ve günlük değişim canlı bardan (quote ile aynı).
  const realAll = allBars.filter((b) => !isSyntheticBar(b));
  const liveBar = realAll.at(-1) ?? null;
  const livePrev = realAll.at(-2) ?? liveBar;
  const liveInfo = liveBarOf(allBars, 'D');
  const price = Number.isFinite(liveBar?.close) ? liveBar.close : closes.at(-1);
  const prev = Number.isFinite(livePrev?.close) ? livePrev.close : closes.at(-2);
  const dayPct = prev > 0 ? round(((price / prev) - 1) * 100) : null;
  const perf = performance(bars);
  const r14 = rsi(closes, 14);
  const e20 = bars.length >= 20 ? emaSeries(closes, 20).at(-1) : null;
  const e50 = bars.length >= 50 ? emaSeries(closes, 50).at(-1) : null;
  const bol = bollinger(closes, 20, 2);
  const vols = bars.map((b) => b.volume ?? 0);
  const v20 = sma(vols.slice(0, -1), 20);
  const volRatio = v20 > 0 ? round((vols.at(-1) ?? 0) / v20) : null;
  const sc = scorecard(bars);
  const st = structure(bars);
  const sr = supportResistance(bars, { perSide: 1 });
  const sup = sr.find((z) => z.side === 'support');
  const res = sr.find((z) => z.side === 'resistance');
  return {
    id: asset.id, code: asset.code, name: asset.name,
    price: round(price), changePct: dayPct, weekPct: perf.hafta, monthPct: perf.ay,
    rsi14: r14 == null ? null : Math.round(r14),
    volumeRatio: volRatio,
    ema20: e20 == null ? null : round(e20),
    ema50: e50 == null ? null : round(e50),
    emaBull: e20 != null && e50 != null ? e20 >= e50 : null,
    bollingerWidthPct: bol?.genislikYuzde ?? null,
    squeeze: bol?.genislikYuzde != null ? bol.genislikYuzde < 9 : false,
    score: sc?.score ?? null, scoreLabel: sc?.label ?? null,
    scoringProfile: sc?.scoringProfile ?? 'full-v1',
    confidence: sc?.confidence ?? null,
    volumeConfirmed: sc?.volumeConfirmed ?? false,
    // v7.3.0: `asOf` analiz uçlarıyla aynı kalsın (son KAPANMIŞ barın kapanışı); canlı bar zamanı ayrı alanda.
    asOf: new Date(barCloseAt(bars.at(-1).time, 'D')).toISOString(),
    lastBarTime: liveBar ? new Date(liveBar.time).toISOString() : null,
    live: Boolean(liveInfo?.live),
    lastBarClosedAt: liveInfo ? new Date(liveInfo.barClosedAt).toISOString() : null,
    structureTrend: st.trend,
    support: sup ? round(sup.high) : null,
    resistance: res ? round(res.low) : null,
    isTavan: dayPct != null && dayPct >= 9.2,
    isTaban: dayPct != null && dayPct <= -9.2,
  };
}

export async function scanBist(universe = 'bist30', filters = {}, opts = {}) {
  const u = UNIVERSES[String(universe ?? 'bist30').toLowerCase()] ?? UNIVERSES.bist30;
  const codes = u.codes;
  const rows = [];
  let idx = 0;
  // Cloudflare Workers eşzamanlı çıkış limiti 6 olduğu için 4 paralel güvenli.
  const worker = async () => {
    while (idx < codes.length) {
      const code = codes[idx++];
      try {
        const { bars } = await getBars(`BIST:${code}`, 'D', ANALYSIS_LIMIT, opts);
        const row = computeScanRow(code, bars);
        if (row) rows.push(row);
      } catch { /* tek sembol hatası tüm taramayı durdurmaz */ }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));

  const preset = String(filters.preset ?? 'all');
  const minRsi = filters.minRsi == null || filters.minRsi === '' ? null : Number(filters.minRsi);
  const maxRsi = filters.maxRsi == null || filters.maxRsi === '' ? null : Number(filters.maxRsi);
  const minVol = filters.minVolumeRatio == null || filters.minVolumeRatio === '' ? null : Number(filters.minVolumeRatio);
  const minScore = filters.minScore == null || filters.minScore === '' ? null : Number(filters.minScore);

  let out = rows.filter((r) => {
    if (minRsi != null && (r.rsi14 == null || r.rsi14 < minRsi)) return false;
    if (maxRsi != null && (r.rsi14 == null || r.rsi14 > maxRsi)) return false;
    if (minVol != null && (r.volumeRatio == null || r.volumeRatio < minVol)) return false;
    if (minScore != null && (r.score == null || r.score < minScore)) return false;
    return true;
  });
  if (preset === 'gainers') out = out.sort((a, b) => (b.changePct ?? -999) - (a.changePct ?? -999));
  else if (preset === 'losers') out = out.sort((a, b) => (a.changePct ?? 999) - (b.changePct ?? 999));
  else if (preset === 'volume') out = out.filter((r) => (r.volumeRatio ?? 0) >= 1.5).sort((a, b) => (b.volumeRatio ?? 0) - (a.volumeRatio ?? 0));
  else if (preset === 'score') out = out.filter((r) => (r.score ?? 0) >= 65).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  else if (preset === 'oversold') out = out.filter((r) => r.rsi14 != null && r.rsi14 < 35).sort((a, b) => a.rsi14 - b.rsi14);
  else if (preset === 'overbought') out = out.filter((r) => r.rsi14 != null && r.rsi14 > 70).sort((a, b) => b.rsi14 - a.rsi14);
  else if (preset === 'ema') out = out.filter((r) => r.emaBull === true).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  else if (preset === 'squeeze') out = out.filter((r) => r.squeeze).sort((a, b) => (a.bollingerWidthPct ?? 99) - (b.bollingerWidthPct ?? 99));
  else out = out.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

  const breadth = {
    total: rows.length,
    up: rows.filter((r) => (r.changePct ?? 0) > 0.05).length,
    down: rows.filter((r) => (r.changePct ?? 0) < -0.05).length,
    flat: rows.filter((r) => Math.abs(r.changePct ?? 0) <= 0.05).length,
    tavan: rows.filter((r) => r.isTavan).length,
    taban: rows.filter((r) => r.isTaban).length,
  };
  const limit = Math.min(50, Math.max(1, Number(filters.limit) || out.length || 30));
  return {
    ok: true,
    universe: u.id, label: u.label,
    scannedAt: new Date().toISOString(),
    scoringProfile: 'full-v1',
    seriesLimit: ANALYSIS_LIMIT,
    meta: seriesMeta([], {
      tf: 'D', isBist: true,
      extra: { syntheticBarsExcluded: null, cleanTailApplied: true, scanCount: rows.length },
    }),
    breadth, matched: out.length, results: out.slice(0, limit),
  };
}
