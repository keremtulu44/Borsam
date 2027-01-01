// Cloudflare Workers uyumlu piyasa verisi + BIST 30 / BIST 50 tarayıcı.
// Doğrudan Yahoo Finance'a çıkar; edge IP engellenirse otomatik olarak bağlı telefondan (proxy_yahoo) çeker.
import { ALL_ASSETS, findAsset, trPlain, ONS_GRAM } from './lib/assets.js';
import {
  cleanTail, isSyntheticBar, barSpanMs, rsi, emaSeries, bollinger, performance, sma,
  structure, supportResistance, round, closedBars, BIST_DAILY_SPAN_MS,
} from './lib/analysis.js';

export { closedBars, BIST_DAILY_SPAN_MS };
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
/**
 * DENETİM 2027-01-01 (W12): enjekte edilen veri kaynağının sözleşmesi belirsizdi.
 * `FETCH_FN` testlerinde herkes `Response` dönüyor (`Response.json(...)`), ama
 * `getBars` çözümlenmiş JSON bekliyordu → `toBars(Response)` boş dizi veriyor ve
 * araç bunu `ok:true` + 0 bar ile "başarılı" sayıyordu. Yani stub'lı testler veri
 * yolunu hiç çalıştırmıyordu (gerçek bir yanılma). Artık iki biçim de desteklenir
 * ve durum kodu/anlaşma hatası sessizce yutulmaz.
 */
async function resolveGrabbed(raw) {
  let json = raw;
  if (raw && typeof raw === 'object' && typeof raw.json === 'function' && typeof raw.status === 'number') {
    if (!raw.ok) {
      const err = new Error(`Veri kaynağı HTTP ${raw.status} döndü.`);
      err.code = 'data_unavailable';
      throw err;
    }
    try { json = await raw.json(); } catch {
      const err = new Error('Veri kaynağı yanıtı çözümlenemedi (JSON bekleniyordu).');
      err.code = 'data_unavailable';
      throw err;
    }
  }
  // Yahoo 200 + `chart.error` gönderebilir (kota/bilinmeyen sembol) — bu "boş veri" değildir, hatadır.
  const chartError = json?.chart?.error;
  if (chartError && (typeof chartError === 'string' ? chartError.trim() : true)) {
    const detail = typeof chartError === 'string' ? chartError : (chartError.description || chartError.code || 'chart_error');
    const err = new Error(`Veri kaynağı hata bildirdi: ${detail}`);
    err.code = 'data_unavailable';
    throw err;
  }
  return json;
}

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

/**
 * BOR-05: gerçek kapanış anı kestirimi. Günlük BIST barı 09:30 TRT'de açılır, 18:10 TRT'de kapanır;
 * `time + 24 saat` yazmak kapanışı ertesi güne (+~15 saat) taşıyordu. Günlük barlarda seans kapanışı,
 * diğer dilimlerde bar açılışı + dilim genişliği kullanılır.
 */
export function barCloseEstimate(time, tf = 'D', isBist = true) {
  const f = normTf(tf);
  if (f === 'D' && isBist) return time + BIST_DAILY_SPAN_MS;
  return barCloseAt(time, f);
}

/** Zaman diliminin milisaniye genişliği (barSpanMs verilmediğinde kullanılır). */
export function spanFromTf(tf) {
  const f = normTf(tf);
  if (f === 'D') return DAY;
  if (f === 'W') return 7 * DAY;
  if (f === 'M') return 30 * DAY;
  return FRAMES[f]?.[1] ?? DAY;
}

/** barCloseEstimate sonucunu yanıt alanlarına çevirir (gelecek kapanış uyarısıyla). */
export function closeInfoOf(time, tf, isBist, now = Date.now()) {
  const est = barCloseEstimate(time, tf, isBist);
  const deltaMs = est - now;
  return {
    barOpen: new Date(time).toISOString(),
    lastBarClosedAt: new Date(est).toISOString(),
    closesInMs: deltaMs,
    barCloseEstimated: true,
    barCloseInFuture: deltaMs > 0,
    ...(deltaMs > 2 * 3600_000 ? { warning: 'live_bar_close_in_future' } : {}),
  };
}

/**
 * Son gerçek bar + canlı mı? BIST günlük barında kapanış 18:10 TRT'dir; küresel
 * varlıklarda ise dilim genişliği (günlükte UTC gece yarısı) kullanılır.
 */
export function liveBarOf(bars = [], tf = 'D', now = Date.now(), isBist = false) {
  const real = bars.filter((b) => !isSyntheticBar(b));
  const last = real.at(-1) ?? null;
  if (!last) return null;
  const barClosedAt = barCloseEstimate(last.time, tf, isBist);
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
    // BOR-16: tek skor profili kimliği (skor kartı full-v2 üretiyor; legacy adı ayrı alanda).
    scoringProfile: 'full-v2',
    legacyProfile: 'full-v1',
    seriesLimit: opts.seriesLimit ?? ANALYSIS_LIMIT,
    // BOR-14: `barCount` gösterge serisinin uzunluğudur; dönen bar sayısı ayrı alanda.
    barCount: used.length,
    indicatorBars: used.length,
    returnedBars: opts.returnedBars ?? (Array.isArray(bars) ? bars.length : used.length),
    barCountNote: 'barCount = indicatorBars (göstergelere giren temiz bar); dönen seri için returnedBars.',
    // BOR-18: BIST günlük barları Yahoo'da 09:30 TRT damgalıdır (seans açılışı 10:00).
    barTimestampConvention: opts.isBist !== false ? 'yahoo_0930' : 'utc',
    fetchedAt: new Date().toISOString(),
    // BOR-05/BOR-18: asOf = son barın SEANS kapanışı (günlük BIST barı 18:10 TRT).
    asOf: last ? new Date(barCloseEstimate(last.time, tf, opts.isBist !== false)).toISOString() : null,
    lastBarClosedAt: last ? new Date(barCloseEstimate(last.time, tf, opts.isBist !== false)).toISOString() : null,
    asOfConvention: opts.isBist !== false ? 'bist_session_close' : 'bar_close',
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

async function fetchYahooJson(path, phoneCall = null, state = null) {
  if (!validateYahooPath(path)) throw new Error('Geçersiz Yahoo Finance yolu.');
  const url = `https://query1.finance.yahoo.com${path}`;
  const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
  try {
    const res = await fetch(url, { headers: { 'User-Agent': ua, Accept: 'application/json' } });
    if (res.ok) { if (state) state.via = 'yahoo'; return await res.json(); }
    throw new Error(`Yahoo HTTP ${res.status}`);
  } catch (err) {
    // Bulut edge IP engellenirse bağlı telefon köprüsü üzerinden dene!
    if (typeof phoneCall === 'function') {
      try {
        const res = await phoneCall('proxy_yahoo', { path }, 12_000);
        if (res?.chart) { if (state) state.via = 'phone'; return res; }
      } catch { /* fallback başarısız */ }
    }
    throw err;
  }
}

// v7.6: derin veri tavanları. Günlük/haftalık/aylıkta Yahoo tarihi (2000'den) çeker;
// 1dk'da Yahoo penceresi zaten 6 günle sınırlı. Limit aşımı sessizce tavana kelepçelenir.
export const BARS_CAP_DEFAULT = 2500;
export const barsCapFor = (tf) => (normTf(tf) === '1' ? 800 : BARS_CAP_DEFAULT);

export async function getBars(query, tf = 'D', limit = 180, { phoneCall = null, fetchFn = null, fromMs = null, toMs = null } = {}) {
  const asset = typeof query === 'object' ? query : findAsset(query);
  if (!asset) throw new Error(`Varlık bulunamadı: ${query}`);
  const f = normTf(tf);
  const lim = Math.min(barsCapFor(f), Math.max(30, Number(limit) || 180));
  const winFrom = Number.isFinite(Number(fromMs)) && fromMs != null ? Number(fromMs) : null;
  const winTo = Number.isFinite(Number(toMs)) && toMs != null ? Number(toMs) : null;
  if (winFrom != null && winTo != null && winFrom >= winTo) throw new Error('fromMs, toMs alanından küçük olmalı.');
  const hasWindow = winFrom != null || winTo != null;
  const cKey = `${asset.id}:${f}:${lim}:${winFrom ?? ''}:${winTo ?? ''}`;
  const hit = cache.get(cKey);
  if (hit && Date.now() - hit.at < CACHE_TTL && !fetchFn) {
    return { asset, tf: f, bars: hit.bars, source: 'cache', cacheHit: true, cacheAgeMs: Date.now() - hit.at, window: hasWindow ? { fromMs: winFrom, toMs: winTo } : null };
  }

  const [interval, span, days] = FRAMES[f];
  const now = Date.now();
  const oldest = days > 5000 ? Date.UTC(2000, 0, 1) : now - days * DAY;
  const stretch = f === 'D' ? 1.6 : f === 'W' || f === 'M' ? 1.25 : 2.5;
  const from = Math.max(oldest, winFrom ?? (now - lim * span * stretch - 4 * DAY));
  const to = Math.min(now + MIN, winTo ?? (now + MIN));
  const mkPath = (sym) => `/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&period1=${Math.floor(from / 1000)}&period2=${Math.ceil(to / 1000)}&includePrePost=false`;
  const state = { via: null };
  const grab = fetchFn ?? ((p) => fetchYahooJson(p, phoneCall, state));
  // Enjekte edilen kaynak Response dönebilir; sözleşmeyi tek noktada düzleştiriyoruz (W12).
  const grabJson = async (p) => resolveGrabbed(await grab(p));

  let bars = [];
  if (asset.synthetic === 'gram') {
    const [ons, fx] = await Promise.all([grabJson(mkPath('GC=F')), grabJson(mkPath('USDTRY=X'))]);
    bars = gramFrom(toBars(ons, f, false), toBars(fx, f, false));
  } else {
    const json = await grabJson(mkPath(asset.yahoo));
    bars = toBars(json, f, asset.market === 'BIST');
  }
  const inWindow = hasWindow
    ? bars.filter((b) => b.time >= from && b.time <= to)
    : bars;
  const finalBars = inWindow.slice(-lim);
  if (!fetchFn && finalBars.length) cacheSet(cKey, { at: Date.now(), bars: finalBars });
  // v7.5.0: veri kaynağı şeffaflığı (get_data_health + meta.source için).
  return {
    asset, tf: f, bars: finalBars,
    source: fetchFn ? 'injected' : (state.via ?? 'yahoo'),
    cacheHit: false,
    cacheAgeMs: 0,
    window: hasWindow ? { fromMs: from, toMs: to } : null,
  };
}

export async function getQuote(query, opts = {}) {
  // v7.3.0 (P0): quote ve candles AYNI seriden okur (aynı limit, aynı cache anahtarı).
  const { asset, bars } = await getBars(query, 'D', ANALYSIS_LIMIT, opts);
  const now = Date.now();
  const isBist = asset.market === 'BIST';
  const live = liveBarOf(bars, 'D', now, isBist);
  if (!live) throw new Error(`Fiyat alınamadı: ${asset.code}`);
  const lastBar = live.bar;
  const real = bars.filter((b) => !isSyntheticBar(b));
  const prevBar = real.at(-2) ?? lastBar;
  const closed = closedBars(bars, 'D', now, isBist);
  const closedLast = closed.at(-1) ?? lastBar;
  const closedPrev = closed.at(-2) ?? closedLast;
  const change = prevBar.close > 0 ? round(((lastBar.close / prevBar.close) - 1) * 100) : 0;
  const closedChange = closedPrev.close > 0 ? round(((closedLast.close / closedPrev.close) - 1) * 100) : 0;
  const clean = cleanTail(closed);
  const sc = scorecard(clean.bars);
  const asOf = new Date(lastBar.time).toISOString();
  // BOR-05: kapanış anı seans kapanışından kestirilir (time+24s hatası giderildi).
  const ci = closeInfoOf(lastBar.time, 'D', asset.market === 'BIST', now);
  const lastBarClosedAt = ci.lastBarClosedAt;
  const quoteWarnings = ci.warning ? [ci.warning] : [];
  const meta = seriesMeta(bars, {
    tf: 'D', clean, scorecard: sc, isBist: asset.market === 'BIST',
    seriesLimit: ANALYSIS_LIMIT,
    extra: {
      base: 'prevClose',
      live: live.live,
      asOf,
      asOfConvention: 'live_bar_open',
      liveBarOpen: asOf,
      barCloseEstimated: ci.barCloseEstimated,
      barCloseInFuture: ci.barCloseInFuture,
      closesInMs: ci.closesInMs,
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
    // v7.5.1: atıf tutarlılığı — quote canlı barın AÇILIŞ anını taşır (veri o andan beri geçerli).
    asOfConvention: 'live_bar_open',
    asOfSource: 'yahoo_live_bar',
    live: live.live,
    lastBarTime: asOf,
    lastBarClosedAt,
    // BOR-05: canlı barın kapanışına kalan süre + gelecek kapanış uyarısı.
    closesInMs: ci.closesInMs,
    barCloseEstimated: ci.barCloseEstimated,
    barCloseInFuture: ci.barCloseInFuture,
    warnings: quoteWarnings,
    // BOR-13: barsAvailable üç farklı anlamda kullanılıyordu; anlamı açık alanlara ayrıldı.
    barsAvailable: real.length,
    barsAvailableMeaning: 'seriesLength',
    seriesLength: real.length,
    returned: real.length,
    loadedBars: null,
    // BOR-19: canlı fiyat ile son KAPANMIŞ bar kapanışı açıkça ayrılır.
    // `price` geriye dönük uyum için SAYI kalır; ayrıntı `priceInfo` alanında.
    priceInfo: {
      live: { value: round(lastBar.close), at: asOf, live: live.live },
      lastClosedBar: { value: round(closedLast.close), at: new Date(closedLast.time).toISOString() },
    },
    // BOR-24: bulut serisinin sınırları (telefon bar indeksiyle karıştırılmasın).
    series: {
      timeframe: 'D', source: 'cloud', barIndexBase: 'cloud',
      barsAvailable: real.length, returned: real.length,
      firstBarTime: real.length ? new Date(real[0].time).toISOString() : null,
      lastBarTime: asOf,
    },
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

export const SCAN_PRESETS = ['all', 'gainers', 'losers', 'volume', 'score', 'oversold', 'overbought', 'ema', 'squeeze'];

/** BOR-28: preset eşikleri artık örtük değil — istemci ve kılavuz aynı tabloyu görür. */
export const PRESET_CONFIG = {
  oversoldRsi: 30,
  overboughtRsi: 70,
  volumeRatio: 1.5,
  score: 65,
  squeezeWidthPct: 9,
  gainersMinChangePct: 0,
  losersMaxChangePct: 0,
};

export const SCAN_FILTER_BOUNDS = {
  minRsi: [0, 100], maxRsi: [0, 100], minVolumeRatio: [0, 50], minScore: [0, 100], limit: [1, 50],
};

/**
 * BOR-02/BOR-03/BOR-31: tarama isteğini SIKI doğrular.
 * - universe bilinmiyorsa `invalid_enum` + allowed (sessizce bist30'a düşmez)
 * - preset bilinmiyorsa `invalid_enum` + allowed
 * - sayısal olmayan filtre `invalid_value`; aralık dışı filtre kırpılır + `filter_out_of_range` uyarısı
 * - minRsi > maxRsi → `empty_range` uyarısı (sonuç boş, hata değil)
 */
export function validateScanRequest({ universe, preset, filters } = {}) {
  const warnings = [];
  const rawU = String(universe ?? 'bist30').trim().toLowerCase();
  const u = UNIVERSES[rawU];
  if (!u) {
    return {
      ok: false,
      error: {
        reason: 'invalid_enum', code: 'invalid_universe', field: 'universe',
        value: universe == null ? null : String(universe), allowed: Object.keys(UNIVERSES),
        hint: 'scan_bist universe yalnız bist30 veya bist50 olabilir.',
      },
    };
  }
  const rawP = String(preset ?? 'all').trim().toLowerCase();
  if (!SCAN_PRESETS.includes(rawP)) {
    return {
      ok: false,
      error: {
        reason: 'invalid_enum', code: 'invalid_preset', field: 'preset',
        value: preset == null ? null : String(preset), allowed: SCAN_PRESETS,
        hint: `Geçerli preset listesi: ${SCAN_PRESETS.join(', ')}`,
      },
    };
  }
  const applied = {};
  for (const [key, [lo, hi]] of Object.entries(SCAN_FILTER_BOUNDS)) {
    const raw = filters?.[key];
    if (raw == null || raw === '') continue;
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      return {
        ok: false,
        error: {
          reason: 'invalid_value', code: 'invalid_filter', field: key, value: String(raw),
          hint: `${key} sayısal olmalı (${lo}..${hi}).`,
        },
      };
    }
    if (n < lo || n > hi) {
      const clamped = Math.min(hi, Math.max(lo, n));
      applied[key] = clamped;
      warnings.push(`filter_out_of_range: ${key}=${n} geçerli aralık ${lo}..${hi} dışında; ${clamped} uygulandı.`);
    } else {
      applied[key] = n;
    }
  }
  if (applied.minRsi != null && applied.maxRsi != null && applied.minRsi > applied.maxRsi) {
    warnings.push(`empty_range: minRsi (${applied.minRsi}) > maxRsi (${applied.maxRsi}); sonuç kümesi boş olacak.`);
    applied.emptyRange = true;
  }
  return { ok: true, universe: u, preset: rawP, filters: applied, warnings };
}

export function computeScanRow(code, allBars, tf = 'D') {
  const asset = findAsset(`BIST:${code}`);
  if (!asset || !Array.isArray(allBars) || allBars.length < 30) return null;
  const { bars } = cleanTail(closedBars(allBars, tf, Date.now(), true));
  if (bars.length < 25) return null;
  const closes = bars.map((b) => b.close);
  // v7.3.0 (P0): göstergeler kapanmış seriden, FİYAT ve değişim canlı bardan (quote ile aynı).
  const realAll = allBars.filter((b) => !isSyntheticBar(b));
  const liveBar = realAll.at(-1) ?? null;
  const livePrev = realAll.at(-2) ?? liveBar;
  const liveInfo = liveBarOf(allBars, tf, Date.now(), true);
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
    timeframe: tf,
    price: round(price), changePct: dayPct, weekPct: perf.hafta, monthPct: perf.ay,
    rsi14: r14 == null ? null : Math.round(r14),
    volumeRatio: volRatio,
    ema20: e20 == null ? null : round(e20),
    ema50: e50 == null ? null : round(e50),
    emaBull: e20 != null && e50 != null ? e20 >= e50 : null,
    bollingerWidthPct: bol?.genislikYuzde ?? null,
    squeeze: bol?.genislikYuzde != null ? bol.genislikYuzde < PRESET_CONFIG.squeezeWidthPct : false,
    score: sc?.score ?? null, scoreLabel: sc?.label ?? null,
    // BOR-16: tek profil kimliği
    scoringProfile: 'full-v2',
    legacyProfile: 'full-v1',
    // BOR-29: skor modeli şeffaf
    scoreBreakdown: sc?.scoreBreakdown ?? null,
    capped: Boolean(sc?.capped), cap: sc?.cap ?? null, capReason: sc?.capReason ?? null,
    atrPct: sc?.atrPct ?? null,
    confidence: sc?.confidence ?? null,
    volumeConfirmed: sc?.volumeConfirmed ?? false,
    asOf: new Date(barCloseEstimate(bars.at(-1).time, tf, true)).toISOString(),
    lastBarTime: liveBar ? new Date(liveBar.time).toISOString() : null,
    live: Boolean(liveInfo?.live),
    lastBarClosedAt: liveInfo ? new Date(barCloseEstimate(liveInfo.bar.time, tf, true)).toISOString() : null,
    structureTrend: st.trend,
    support: sup ? round(sup.high) : null,
    resistance: res ? round(res.low) : null,
    isTavan: dayPct != null && dayPct >= 9.2,
    isTaban: dayPct != null && dayPct <= -9.2,
  };
}

/** BOR-30: tavan/eşit skorda ayırt edici sıralama (eşit skorlu grup aynı tieGroup'u paylaşır). */
function tieCompare(a, b) {
  const num = (x, y) => (y ?? -Infinity) - (x ?? -Infinity);
  return num(a.score, b.score)
    || (Number(b.volumeConfirmed) - Number(a.volumeConfirmed))
    || num(a.volumeRatio, b.volumeRatio)
    || num(a.changePct, b.changePct)
    || num(a.atrPct, b.atrPct)
    || String(a.code).localeCompare(String(b.code));
}

export async function scanBist(universe = 'bist30', filters = {}, opts = {}) {
  const req = validateScanRequest({ universe, preset: filters?.preset, filters });
  if (!req.ok) {
    return { ok: false, ...req.error, warnings: [], matched: 0, returned: 0, results: [] };
  }
  const u = req.universe;
  const rawTimeframe = opts.timeframe ?? filters?.timeframe ?? 'D';
  const tf = resolveTf(rawTimeframe);
  if (!tf) {
    return {
      ok: false, reason: 'invalid_enum', code: 'invalid_timeframe', field: 'timeframe',
      value: String(rawTimeframe), allowed: Object.keys(FRAMES), warnings: [], matched: 0, returned: 0, results: [],
    };
  }
  const codes = u.codes;
  const rows = [];
  let idx = 0;
  // Cloudflare Workers eşzamanlı çıkış limiti 6 olduğu için 4 paralel güvenli.
  const worker = async () => {
    while (idx < codes.length) {
      const code = codes[idx++];
      try {
        const { bars } = await getBars(`BIST:${code}`, tf, ANALYSIS_LIMIT, opts);
        const row = computeScanRow(code, bars, tf);
        if (row) rows.push(row);
      } catch { /* tek sembol hatası tüm taramayı durdurmaz */ }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));

  const { minRsi, maxRsi, minVol, minScore } = {
    minRsi: req.filters.minRsi ?? null,
    maxRsi: req.filters.maxRsi ?? null,
    minVol: req.filters.minVolumeRatio ?? null,
    minScore: req.filters.minScore ?? null,
  };
  const preset = req.preset;
  let out = rows.filter((r) => {
    if (minRsi != null && (r.rsi14 == null || r.rsi14 < minRsi)) return false;
    if (maxRsi != null && (r.rsi14 == null || r.rsi14 > maxRsi)) return false;
    if (minVol != null && (r.volumeRatio == null || r.volumeRatio < minVol)) return false;
    if (minScore != null && (r.score == null || r.score < minScore)) return false;
    return true;
  });

  // BOR-27: gainers/losers artık SIRALAMA değil FİLTRE (pozitif/negatif değişim şartı).
  if (preset === 'gainers') out = out.filter((r) => (r.changePct ?? 0) > PRESET_CONFIG.gainersMinChangePct);
  else if (preset === 'losers') out = out.filter((r) => (r.changePct ?? 0) < PRESET_CONFIG.losersMaxChangePct);
  else if (preset === 'volume') out = out.filter((r) => (r.volumeRatio ?? 0) >= PRESET_CONFIG.volumeRatio);
  else if (preset === 'score') out = out.filter((r) => (r.score ?? 0) >= PRESET_CONFIG.score);
  else if (preset === 'oversold') out = out.filter((r) => r.rsi14 != null && r.rsi14 <= PRESET_CONFIG.oversoldRsi);
  else if (preset === 'overbought') out = out.filter((r) => r.rsi14 != null && r.rsi14 >= PRESET_CONFIG.overboughtRsi);
  else if (preset === 'ema') out = out.filter((r) => r.emaBull === true);
  else if (preset === 'squeeze') out = out.filter((r) => r.squeeze);

  out = out.sort(tieCompare);
  // BOR-30: eşit skorlu satırlar tieGroup ile işaretlenir.
  let group = 0, prevScore = null;
  out = out.map((r) => {
    if (prevScore == null || r.score !== prevScore) { group += 1; prevScore = r.score; }
    return { ...r, tieGroup: group };
  });

  const upCount = rows.filter((r) => (r.changePct ?? 0) > 0.05).length;
  const downCount = rows.filter((r) => (r.changePct ?? 0) < -0.05).length;
  const avgScore = rows.length ? Math.round((rows.reduce((a, r) => a + (r.score ?? 0), 0) / rows.length) * 10) / 10 : null;
  // BOR-43: genişlik özeti — eski anahtarlar korunur, okunur adlar eklendi.
  const breadth = {
    total: rows.length,
    up: upCount,
    down: downCount,
    flat: rows.filter((r) => Math.abs(r.changePct ?? 0) <= 0.05).length,
    tavan: rows.filter((r) => r.isTavan).length,
    taban: rows.filter((r) => r.isTaban).length,
    scanned: rows.length,
    advancers: upCount,
    decliners: downCount,
    avgScore,
  };
  // BOR-03: limit kırpılır ve uygulanan değer yanıtta görünür.
  const rawLimit = req.filters.limit ?? out.length ?? 30;
  const limit = Math.min(50, Math.max(1, Number(rawLimit) || out.length || 30));
  const results = out.slice(0, limit);
  return {
    ok: true,
    universe: u.id, label: u.label,
    timeframe: tf,
    scannedAt: new Date().toISOString(),
    scoringProfile: 'full-v2',
    legacyProfile: 'full-v1',
    seriesLimit: ANALYSIS_LIMIT,
    // BOR-28: preset + eşik tablosu yanıtta
    preset,
    presetConfig: PRESET_CONFIG,
    filterBounds: SCAN_FILTER_BOUNDS,
    filtersApplied: { ...req.filters, limit },
    meta: seriesMeta([], {
      tf, isBist: true,
      extra: { syntheticBarsExcluded: null, cleanTailApplied: true, scanCount: rows.length, timeframe: tf },
    }),
    breadth,
    matched: out.length,
    returned: results.length,
    // Satır listesi iki adla: `results` (eski) + `rows` (kılavuzda belgelenen ad).
    results,
    rows: results,
    // BOR-30: aynı skoru paylaşan kodlar tek yerde (6 hisse 85'te eşitlenebiliyordu).
    tieGroup: (() => {
      const groups = new Map();
      for (const r of out) {
        if (r.score == null) continue;
        if (!groups.has(r.score)) groups.set(r.score, []);
        groups.get(r.score).push(r.code);
      }
      const ties = [...groups.entries()].filter(([, codes]) => codes.length > 1).sort((a, b) => b[1].length - a[1].length);
      return ties.length ? { score: ties[0][0], codes: ties[0][1], groups: ties.map(([score, codes]) => ({ score, codes })) } : null;
    })(),
    warnings: req.warnings,
  };
}
