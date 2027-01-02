// Piyasa verisi: zincir Worker REST → TV beslemesi → Yahoo → son iyi önbellek (v7.7).
// Yahoo ayağı: Yahoo Finance grafik uç noktası -> Vela'nın beklediği mumlar.
// BIST (.IS, seans dilimleri) + Emtia (GC=F, SI=F) + Döviz (USDTRY=X) tek sağlayıcıda.
// Gram Altın sentetiktir: Ons Altın (USD) x USD/TRY / 31,1034768.
import { getJson, request } from './net.js';
import { restCandles, restQuote, restTvCandles, restTvQuote } from './rest.js';
import SYMBOLS from './symbols.json' with { type: 'json' };
import { findAsset, EXTRA_ASSETS, ONS_GRAM } from './assets.js';

const MIN = 60_000, DAY = 86_400_000;
export const symbols = SYMBOLS.map(([ticker, name, type]) => ({ ticker, name, type }));
const byTicker = new Map(symbols.map((s) => [s.ticker, s]));
export const findSymbol = (t) => byTicker.get(String(t ?? '').replace(/^.*:/, '').toUpperCase());

// Yahoo aralığı, mum süresi, Yahoo'nun izin verdiği en eski gün.
const FRAMES = {
  1: ['1m', MIN, 6], 5: ['5m', 5 * MIN, 59], 15: ['15m', 15 * MIN, 59], 30: ['30m', 30 * MIN, 59],
  60: ['60m', 60 * MIN, 729], 120: ['60m', 120 * MIN, 729], 240: ['60m', 240 * MIN, 729],
  D: ['1d', DAY, 36500], W: ['1wk', 7 * DAY, 36500], M: ['1mo', 30 * DAY, 36500],
};
/**
 * v7.3.0: hem Vela/kanonik (15, 60, 240, D, W, M) hem kısa yazım (15m, 1h, 4h, 1d, 1w, 1M, 15dk, 1sa) kabul edilir.
 * Belirsizlik kuralı: tek harf `M`/`1M` = AYLIK; sayı+M (15M, 30M) = DAKİKA. Geçersiz giriş null döner (sessizce yutulmaz).
 */
export const normTf = (tf) => {
  const raw = String(tf ?? '').trim();
  if (!raw) return null;
  const up = raw.toUpperCase().replace(/\s+/g, '');
  if (FRAMES[up]) return up;
  // Küçük `m` = DAKİKA (1m, 15m); büyük `M` = AYLIK (1M). Harf büyüklüğü belirsizliği çözer.
  const lowerM = /^(\d+)m$/.exec(raw.replace(/\s+/g, ''));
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
  return FRAMES[up] ? up : null;
};

const TRT = 3 * 3600_000; // Türkiye yıl boyu UTC+3
const dayStart = (t) => Math.floor((t + TRT) / DAY) * DAY - TRT;
const OPEN = 9.5 * 3600_000; // Yahoo saatlik mumları 09:30'dan başlatır

/** Mumun ait olduğu dilimin başlangıcı (BIST seansına göre). */
export function bucket(t, tf) {
  const d = dayStart(t);
  if (tf === 'D') return d + OPEN;
  if (tf === 'W') return d - ((new Date(d + TRT).getUTCDay() + 6) % 7) * DAY + OPEN;
  if (tf === 'M') { const x = new Date(d + TRT); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1) - TRT + OPEN; }
  const span = FRAMES[tf][1], base = d + (span >= 60 * MIN ? OPEN : 0);
  return base + Math.floor((t - base) / span) * span;
}

/** Küresel varlıklarda (emtia/döviz) dilim: UTC gün/hafta/ay, saatliklerde düz ızgara. */
export function bucketGlobal(t, tf) {
  if (tf === 'D') return Math.floor(t / DAY) * DAY;
  if (tf === 'W') { const d = Math.floor(t / DAY) * DAY; return d - ((new Date(d).getUTCDay() + 6) % 7) * DAY; }
  if (tf === 'M') { const x = new Date(t); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1); }
  const span = FRAMES[tf][1];
  return Math.floor(t / span) * span;
}

const cents = (x) => (x == null ? null : Math.round(x * 100) / 100);

/** Yahoo yanıtını sıralı, tekrarsız, dilime oturmuş mumlara çevirir (BIST). */
export function toBars(json, tf) {
  const r = json?.chart?.result?.[0], q = r?.indicators?.quote?.[0];
  if (!r?.timestamp || !q) return [];
  const map = new Map();
  r.timestamp.forEach((s, i) => {
    const [o, h, l, c] = [q.open[i], q.high[i], q.low[i], q.close[i]].map(cents), v = q.volume[i];
    if (c == null || o == null || h == null || l == null) return;
    const time = bucket(s * 1000, tf), p = map.get(time);
    if (!p) map.set(time, { time, open: o, high: Math.max(o, h, l, c), low: Math.min(o, h, l, c), close: c, volume: v ?? 0 });
    else {
      // Aynı dilime düşen sonraki mumun açılışı/düşüğu önceki aralığın dışına
      // çıkabilir; yalnızca close'u değil tüm OHLC uçlarını birleştir.
      p.high = Math.max(p.high, o, h, l, c);
      p.low = Math.min(p.low, o, h, l, c);
      p.close = c;
      p.volume += v ?? 0; // haftalık/aylıkta bugünkü işlem ayrı satır gelir
    }
  });
  return [...map.values()].sort((a, b) => a.time - b.time);
}

/** Dilimlemesiz ham Yahoo mumları (küresel varlıklar + gram sentezi için). */
export function toRawBars(json) {
  const r = json?.chart?.result?.[0], q = r?.indicators?.quote?.[0];
  if (!r?.timestamp || !q) return [];
  const out = [];
  r.timestamp.forEach((s, i) => {
    const c = q.close[i];
    if (c == null || q.open[i] == null) return;
    out.push({
      time: s * 1000, open: q.open[i], high: Math.max(q.open[i], q.high[i] ?? q.open[i], q.low[i] ?? q.open[i], c),
      low: Math.min(q.open[i], q.high[i] ?? q.open[i], q.low[i] ?? q.open[i], c), close: c, volume: q.volume?.[i] ?? 0,
    });
  });
  return out.sort((a, b) => a.time - b.time);
}

/** Mumları verilen dilim fonksiyonuyla birleştirir (60dk -> 120dk/240dk gibi). */
export function aggregate(bars, tf, bk = bucketGlobal) {
  const map = new Map();
  for (const b of bars) {
    const time = bk(b.time, tf), p = map.get(time);
    if (!p) map.set(time, { time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume ?? 0 });
    else { p.high = Math.max(p.high, b.high); p.low = Math.min(p.low, b.low); p.close = b.close; p.volume += b.volume ?? 0; }
  }
  return [...map.values()].sort((a, b) => a.time - b.time);
}

const chartUrl = (yahooSymbol, interval, from, to) =>
  `/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${interval}&period1=${Math.floor(from / 1000)}&period2=${Math.ceil(to / 1000)}&includePrePost=false`;
const bistUrl = (ticker, interval, from, to) => chartUrl(`${ticker}.IS`, interval, from, to);

async function fetchGlobalBars(yahooSymbol, tf, range = {}) {
  const [interval, span, days] = FRAMES[tf], now = Date.now();
  const oldest = days > 5000 ? Date.UTC(2000, 0, 1) : now - days * DAY;
  const to = Math.min(range.to ?? now, now) + MIN;
  const stretch = tf === 'D' ? 1.5 : tf === 'W' || tf === 'M' ? 1.2 : 2.5;
  let from = range.from ?? (range.limit ? to - range.limit * span * stretch - 3 * DAY : oldest);
  from = Math.max(from, oldest);
  if (from >= to) return [];
  const json = await getJson(chartUrl(yahooSymbol, interval, from, to));
  let bars = toRawBars(json);
  if (tf === '120' || tf === '240') bars = aggregate(bars, tf);
  else if (tf === '60' || tf === '30' || tf === '15' || tf === '5' || tf === '1') bars = aggregate(bars, tf);
  const filtered = bars.filter((b) => (range.from == null || b.time >= range.from - span) && (range.to == null || b.time <= range.to));
  return range.limit ? filtered.slice(-range.limit) : filtered;
}

/**
 * Gram Altın sentezi: ons mumları aynı dilimde USD/TRY kapanışıyla çarpılır.
 * Kur mumunda eksik dilim olursa en yakın önceki kur kapanışı taşınır.
 */
export function gramFrom(onsBars, fxBars, tf) {
  const bk = tf && FRAMES[tf] ? bucketGlobal : null;
  const fxBy = new Map();
  for (const b of fxBars) fxBy.set(bk ? bk(b.time, tf) : b.time, b.close);
  const fxSorted = [...fxBy.entries()].sort((a, b) => a[0] - b[0]);
  let fi = 0, lastFx = fxSorted[0]?.[1];
  const fxAt = (t) => { while (fi < fxSorted.length && fxSorted[fi][0] <= t) { lastFx = fxSorted[fi][1]; fi++; } return lastFx; };
  const out = [];
  for (const b of onsBars) {
    const t = bk ? bk(b.time, tf) : b.time, fx = fxAt(Math.max(t, b.time));
    if (!fx) continue;
    const k = fx / ONS_GRAM;
    out.push({ time: t, open: b.open * k, high: b.high * k, low: b.low * k, close: b.close * k, volume: b.volume ?? 0 });
  }
  // Aynı dileme düşen ardışık mumları birleştir
  return aggregate(out, tf ?? 'D').map((b, i, a) => (i && a[i - 1].time === b.time ? b : b)).filter((b, i, a) => i === 0 || b.time !== a[i - 1].time);
}

const marketOpen = () => {
  const x = new Date(Date.now() + TRT), d = x.getUTCDay(), m = x.getUTCHours() * 60 + x.getUTCMinutes();
  return d > 0 && d < 6 && m >= 590 && m <= 1110; // 09:50 - 18:30, gecikme payıyla
};
/** BIST seansı açık mı (uygulama tarafı poll/alarm kapısı bunu kullanır). */
export const isBistSessionOpen = marketOpen;

// --- Veri zinciri (v7.7): Worker REST → TV → Yahoo → son iyi önbellek ---
// Yapılandırma main.js tarafından setDataChain ile verilir (Ayarlar → MCP adresi/token).
// Tek-uçan-istek disiplini (P0-3): aynı anahtarla ikinci çağrı aynı vaadi bekler.
let chainCfg = null;
export function setDataChain(cfg) { chainCfg = cfg?.base && cfg?.token ? cfg : null; }
export const dataChainCfg = () => chainCfg;

const inflight = new Map();
function dedupe(key, fn) {
  const p = inflight.get(key);
  if (p) return p;
  const q = Promise.resolve().then(fn).finally(() => inflight.delete(key));
  inflight.set(key, q);
  return q;
}

const barsCache = new Map(); // "assetId|tf" -> son başarılı seri (çevrimdışı yedek)
const quoteCache = new Map(); // assetId -> son başarılı kota
function rememberBars(key, data) {
  if (!data?.length) return;
  barsCache.set(key, data);
  if (barsCache.size > 160) barsCache.delete(barsCache.keys().next().value);
}
// Taze fiyat önbelleği: aynı varlık için ana ekran, bant, kart ve alarm döngüsü kısa sürede
// tekrar tekrar ağa çıkmasın diye başarılı yanıt QUOTE_FRESH_MS boyunca yeniden kullanılır.
const QUOTE_FRESH_MS = 15_000;
const freshQuotes = new Map(); // assetId -> { q, at }
function rememberQuote(id, q) {
  if (q?.price == null) return;
  quoteCache.set(id, q);
  freshQuotes.set(id, { q, at: Date.now() });
  while (freshQuotes.size > 512) freshQuotes.delete(freshQuotes.keys().next().value);
  while (quoteCache.size > 512) quoteCache.delete(quoteCache.keys().next().value);
}
const sliceLimit = (data, limit) => (limit && data.length > limit ? data.slice(-limit) : data);
const cachedForRange = (key, range = {}) => {
  const cached = barsCache.get(key);
  if (!cached?.length) return [];
  const filtered = cached.filter((b) => (range.from == null || b.time >= range.from)
    && (range.to == null || b.time <= range.to));
  return sliceLimit(filtered, range.limit);
};

/** Varlığın TradingView sembolü (bilinmiyorsa null → TV adımı atlanır). */
const tvSymbolOf = (a) => {
  if (!a) return null;
  if (a.tv) return a.tv;
  if (a.market === 'BIST') return `BIST:${a.code}`;
  if (a.id === 'EMTIA:ONSALTIN') return 'TVC:GOLD';
  if (a.id === 'FX:USDTRY') return 'FX_IDC:USDTRY';
  return null; // gram sentezi TV'de de ons × kur ile hesaplanır
};

export class MarketProvider {
  constructor(market = 'BIST') { this.market = market; }

  info() {
    const names = { BIST: 'Borsa İstanbul', EMTIA: 'Altın & Gümüş', FX: 'Döviz' };
    return { name: names[this.market] ?? this.market, supportedTimeframes: ['1', '5', '15', '30', '60', '120', '240', '1D', 'W', '1M'] };
  }

  async listSymbols() {
    if (this.market === 'BIST') return symbols.map((s) => ({ ticker: s.ticker, description: s.name, type: s.type, prefix: 'BIST' }));
    return EXTRA_ASSETS.filter((a) => a.market === this.market).map((a) => ({ ticker: a.code, description: a.name, type: a.kind, prefix: a.market }));
  }

  async getSymbolInfo(ticker) {
    const a = findAsset(`${this.market}:${ticker}`) ?? findAsset(ticker);
    const isBist = this.market === 'BIST';
    return {
      ticker, description: a?.name ?? ticker, type: a?.kind ?? 'stock', currency: a?.currency ?? 'TRY',
      timezone: isBist ? 'Europe/Istanbul' : 'UTC',
      session: isBist ? '0930-1800' : '0100-2300', mintick: a?.decimals >= 4 ? 0.0001 : 0.01, pricescale: 10 ** (a?.decimals ?? 2), minmov: 1,
      timeframes: { finest: '1', default: '1D' },
    };
  }

  /** Yahoo ayağı (zincirin üçüncüsü): önceki doğrudan davranış aynen korunur. */
  async #yahooBars(asset, tf, range = {}) {
    if (asset.market === 'BIST') return this.#bistBars(asset.code, tf, range);
    if (asset.synthetic === 'gram') {
      const [ons, fx] = await Promise.all([
        fetchGlobalBars('GC=F', tf, range),
        fetchGlobalBars('USDTRY=X', tf, range),
      ]);
      return gramFrom(ons, fx, tf);
    }
    return fetchGlobalBars(asset.yahoo, tf, range);
  }

  /**
   * Zincir: Worker REST (ETag'li) → TV beslemesi (worker üzerinden) → Yahoo → son iyi önbellek.
   * from/to penceresi istenirse worker limit tabanlı olduğu için doğrudan Yahoo'ya gidilir.
   */
  async getBars(ticker, timeframe, range = {}) {
    const tf = normTf(timeframe);
    if (!tf) return [];
    const asset = findAsset(`${this.market}:${ticker}`) ?? findAsset(ticker);
    if (!asset) return [];
    const cacheKey = `${asset.id}|${tf}`;
    const key = `bars:${cacheKey}:${range.limit ?? ''}:${range.from ?? ''}:${range.to ?? ''}`;
    return dedupe(key, async () => {
      if (chainCfg && range.from == null && range.to == null) {
        try {
          const r = await restCandles(chainCfg, asset.id, tf, range.limit ?? 500);
          if (r.notModified) {
            const c = cachedForRange(cacheKey, range);
            if (c.length) return c;
          } else if (r.bars?.length) {
            rememberBars(cacheKey, r.bars);
            return sliceLimit(r.bars, range.limit);
          }
        } catch { /* sıradaki halka */ }
        try {
          const tv = await new TvProvider().getBars(asset.code, tf, range);
          if (tv?.length) { rememberBars(cacheKey, tv); return sliceLimit(tv, range.limit); }
        } catch { /* sıradaki halka */ }
      }
      try {
        const y = await this.#yahooBars(asset, tf, range);
        if (y?.length) { rememberBars(cacheKey, y); return y; }
      } catch { /* önbelleğe düş */ }
      return cachedForRange(cacheKey, range);
    });
  }

  async #bistBars(ticker, tf, range) {
    const [interval, span, days] = FRAMES[tf], now = Date.now();
    const oldest = days > 5000 ? Date.UTC(2000, 0, 1) : now - days * DAY;
    const to = Math.min(range.to ?? now, now) + MIN;
    const stretch = tf === 'D' ? 1.6 : tf === 'W' || tf === 'M' ? 1.1 : 4.6;
    let from = range.from ?? (range.limit ? to - range.limit * span * stretch - 5 * DAY : oldest);
    from = Math.max(from, oldest);
    if (from >= to) return [];
    if (tf === '120' || tf === '240' || tf === 'W' || tf === 'M') from = Math.max(oldest, from - span);
    const bars = toBars(await getJson(bistUrl(ticker, interval, from, to)), tf)
      .filter((b) => (range.from == null || b.time >= range.from) && (range.to == null || b.time <= range.to));
    return range.limit ? bars.slice(-range.limit) : bars;
  }

  subscribe(ticker, timeframe, onBar) {
    let timer, stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (!document.hidden) {
        try { for (const b of (await this.getBars(ticker, timeframe, { limit: 2 }))) if (!stopped) onBar(b); }
        catch { /* bağlantı koptuysa bir sonraki turda yeniden denenir */ }
      }
      if (!stopped) timer = setTimeout(tick, marketOpen() ? 30_000 : 300_000);
    };
    timer = setTimeout(tick, 15_000);
    return () => { stopped = true; clearTimeout(timer); };
  }
}

export class BistProvider extends MarketProvider { constructor() { super('BIST'); } }

/**
 * TV (TradingView) besleme sağlayıcısı: Yahoo'nun yanındaki ikinci kaynak.
 * Mumlar worker üzerinden çekilir (/api/tv/candles; worker TV_CHARTDATA_URL
 * tanımlıysa TV grafik verisini, değilse 503 döner). Kota önce worker
 * /api/tv/quote, sonra doğrudan TV tarayıcı API'si (scanner) denenir; nativesiz
 * tarayıcıda CORS düşerse zincir sessizce Yahoo'ya devam eder.
 */
export class TvProvider extends MarketProvider {
  constructor() { super('TV'); }

  async getBars(ticker, timeframe, range = {}) {
    const tf = normTf(timeframe);
    if (!tf || !chainCfg || range.from != null || range.to != null) return [];
    const asset = findAsset(ticker) ?? findAsset(`BIST:${ticker}`);
    if (!asset) return [];
    return (await restTvCandles(chainCfg, asset.id, tf, range.limit ?? 500)) ?? [];
  }

  /** TV kotası: { price, change, time } ya da null. Gram altında ons × kur bileşiği. */
  async quoteFor(asset) {
    if (!asset) return null;
    if (asset.synthetic === 'gram') {
      const [ons, fx] = await Promise.all([
        this.quoteFor(findAsset('EMTIA:ONSALTIN')),
        this.quoteFor(findAsset('FX:USDTRY')),
      ]);
      if (ons?.price == null || fx?.price == null) return null;
      return {
        price: (ons.price * fx.price) / ONS_GRAM,
        change: ons.change != null && fx.change != null ? ((1 + ons.change / 100) * (1 + fx.change / 100) - 1) * 100 : null,
        time: Date.now(),
      };
    }
    if (chainCfg) {
      const q = await restTvQuote(chainCfg, asset.id);
      if (q?.price != null) return q;
    }
    const sym = tvSymbolOf(asset);
    if (!sym) return null;
    try {
      const { status, body } = await request('https://scanner.tradingview.com/global/scan', {
        method: 'POST',
        timeout: 8_000,
        data: { symbols: { tickers: [sym] }, columns: ['close', 'change', 'open', 'high', 'low', 'volume'] },
      });
      const row = body?.data?.[0]?.d;
      if (status >= 400 || !Array.isArray(row) || row[0] == null) return null;
      return { price: row[0], change: row[1] ?? null, time: Date.now() };
    } catch { return null; }
  }
}

/** Varlık için mumlar (izleme listesi / özet / karşılaştırma). assetId veya kod alabilir. */
export async function barsOf(assetOrId, tf = 'D', limit = 250) {
  const a = typeof assetOrId === 'string' ? findAsset(assetOrId) : assetOrId;
  if (!a) return [];
  return new MarketProvider(a.market).getBars(a.code, tf, { limit });
}

/** İzleme listesi için son fiyat ve günlük değişim (%). */
export async function quote(ticker) {
  const now = Date.now();
  const j = await getJson(bistUrl(String(ticker).replace(/^.*:/, '').toUpperCase(), '1d', now - 10 * DAY, now + MIN));
  const m = j?.chart?.result?.[0]?.meta, bars = toBars(j, 'D');
  const price = m?.regularMarketPrice ?? bars.at(-1)?.close, prev = bars.at(-2)?.close;
  return { price, change: m?.regularMarketChangePercent ?? (prev ? (price / prev - 1) * 100 : null), time: (m?.regularMarketTime ?? 0) * 1000 };
}

/** Yahoo kotası (zincirin üçüncüsü): önceki doğrudan davranış aynen korunur. */
async function yahooQuoteAsset(a) {
  if (a.market === 'BIST') return quote(a.code);
  if (a.synthetic === 'gram') {
    const [ons, fx] = await Promise.all([quoteAsset('EMTIA:ONSALTIN'), quoteAsset('FX:USDTRY')]);
    if (ons.price == null || fx.price == null) return { price: null, change: null, time: Date.now() };
    const price = (ons.price * fx.price) / ONS_GRAM;
    const change = ons.change != null && fx.change != null ? ((1 + ons.change / 100) * (1 + fx.change / 100) - 1) * 100 : null;
    return { price, change, time: Date.now() };
  }
  const now = Date.now();
  const j = await getJson(chartUrl(a.yahoo, '1d', now - 10 * DAY, now + MIN));
  const m = j?.chart?.result?.[0]?.meta, bars = toRawBars(j);
  const price = m?.regularMarketPrice ?? bars.at(-1)?.close, prev = bars.at(-2)?.close;
  return { price, change: m?.regularMarketChangePercent ?? (prev ? (price / prev - 1) * 100 : null), time: (m?.regularMarketTime ?? 0) * 1000 };
}

/**
 * Zincir kotası (v7.7): Worker /api/quote → TV → Yahoo → son iyi kota.
 * Tek-uçan-istek: aynı varlık için eşzamanlı çağrılar tek isteğe iner (P0-3).
 * Gram altında kur etkisi bileşik hesaplanır (TV/Yahoo halkalarında aynı formül).
 */
export async function quoteAsset(assetOrId) {
  const a = typeof assetOrId === 'string' ? findAsset(assetOrId) : assetOrId;
  if (!a) return { price: null, change: null };
  const fresh = freshQuotes.get(a.id);
  if (fresh && Date.now() - fresh.at < QUOTE_FRESH_MS) return fresh.q;
  return dedupe(`q:${a.id}`, async () => {
    if (chainCfg) {
      try {
        const q = await restQuote(chainCfg, a.id);
        if (q?.price != null) { rememberQuote(a.id, q); return q; }
      } catch { /* sıradaki halka */ }
    }
    try {
      const q = await new TvProvider().quoteFor(a);
      if (q?.price != null) { rememberQuote(a.id, q); return q; }
    } catch { /* sıradaki halka */ }
    try {
      const q = await yahooQuoteAsset(a);
      if (q?.price != null) {
        rememberQuote(a.id, q);
        return q;
      }
      // Boş/çöp Yahoo yanıtı da bir hata değildir ama "son iyi kota" yerine
      // null fiyat dönmemeli; önceki başarılı kota kullanılmalı.
      return quoteCache.get(a.id) ?? q ?? { price: null, change: null };
    } catch {
      return quoteCache.get(a.id) ?? { price: null, change: null };
    }
  });
}
