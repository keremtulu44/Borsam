// BIST 30 / BIST 50 istek üzerine (on-demand) tarayıcı ve sinyal filtresi.
// Açılışta sıfır ağ isteği; kullanıcı veya AI istediğinde paralel kuyrukla tarayıp önbelleğe alır.
import { barsOf } from './yahoo.js';
import { findAsset } from './assets.js';
import { cleanTail, rsi, emaSeries, bollinger, performance, sma, structure, supportResistance, round } from './analysis.js';
import { scorecard } from './scorecard.js';
import { plain } from './commands.js';

// symbols.json ile doğrulanmış 30 ve 50 BIST likit sembolü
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

export const PRESETS = [
  ['all', 'Tümü'],
  ['gainers', 'Yükselen / Tavan'],
  ['losers', 'Düşen / Dip'],
  ['volume', 'Hacim ≥1,5×'],
  ['score', 'Skor ≥65'],
  ['oversold', 'RSI <35'],
  ['overbought', 'RSI >70'],
  ['ema', 'EMA20>50'],
  ['squeeze', 'Sıkışma'],
];

const CACHE_TTL_MS = 10 * 60 * 1000;
const memCache = new Map();

const cacheKey = (u) => `borsam.scan.${u}`;

/** Önbellekte taze tarama varsa döndürür. */
export function loadScanCache(universe = 'bist30', maxAgeMs = CACHE_TTL_MS) {
  const m = memCache.get(universe);
  if (m && Date.now() - m.at <= maxAgeMs) return m;
  try {
    const raw = JSON.parse(localStorage.getItem(cacheKey(universe)) || 'null');
    if (raw?.rows?.length && Date.now() - raw.at <= maxAgeMs) {
      memCache.set(universe, raw);
      return raw;
    }
  } catch { /* yok */ }
  return null;
}

export function saveScanCache(universe, payload) {
  memCache.set(universe, payload);
  try { localStorage.setItem(cacheKey(universe), JSON.stringify(payload)); } catch { /* depolama dolu */ }
}

/** Tek bir hissenin mumlarından tüm radar indikatörlerini üretir. */
export function computeScanRow(code, allBars) {
  const asset = findAsset(`BIST:${code}`);
  if (!asset || !Array.isArray(allBars) || allBars.length < 30) return null;
  const { bars } = cleanTail(allBars);
  if (bars.length < 25) return null;
  const closes = bars.map((b) => b.close);
  const price = closes.at(-1);
  const prev = closes.at(-2);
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
    id: asset.id,
    code: asset.code,
    name: asset.name,
    fiyat: round(price),
    gunluk: dayPct,
    hafta: perf.hafta,
    ay: perf.ay,
    rsi14: r14 == null ? null : Math.round(r14),
    hacimKati: volRatio,
    ema20: e20 == null ? null : round(e20),
    ema50: e50 == null ? null : round(e50),
    emaBull: e20 != null && e50 != null ? e20 >= e50 : null,
    bollingerGenislik: bol?.genislikYuzde ?? null,
    sikisma: bol?.genislikYuzde != null ? bol.genislikYuzde < 9 : false,
    skor: sc?.score ?? null,
    skorEtiket: sc?.label ?? null,
    skorTon: sc?.tone ?? 'mid',
    yapiYon: st.trend,
    destek: sup ? round(sup.high) : null,
    direnc: res ? round(res.low) : null,
    destekUzaklik: sup ? round(((price - sup.high) / price) * 100) : null,
    direncUzaklik: res ? round(((res.low - price) / price) * 100) : null,
    isTavan: dayPct != null && dayPct >= 9.2,
    isTaban: dayPct != null && dayPct <= -9.2,
  };
}

/**
 * Seçili evreni eşzamanlılık sınırlı kuyrukla tarar (varsayılan 4 paralel).
 */
export async function scanUniverse(universe = 'bist30', {
  concurrency = 4,
  signal = null,
  onProgress = () => {},
  fetchBars = (id) => barsOf(id, 'D', 120),
  force = false,
} = {}) {
  if (!force) {
    const cached = loadScanCache(universe);
    if (cached) return { ...cached, fromCache: true };
  }
  const u = UNIVERSES[universe] ?? UNIVERSES.bist30;
  const codes = u.codes;
  const rows = [];
  let idx = 0;
  let done = 0;

  const worker = async () => {
    while (idx < codes.length) {
      if (signal?.aborted) return;
      const code = codes[idx++];
      try {
        const bs = await fetchBars(`BIST:${code}`);
        const row = computeScanRow(code, bs);
        if (row) rows.push(row);
      } catch { /* tek hisse hatası taramayı durdurmaz */ }
      done++;
      onProgress({ done, total: codes.length, code, found: rows.length });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, codes.length) }, worker));
  if (signal?.aborted) throw new DOMException('Tarama durduruldu.', 'AbortError');
  const payload = { universe: u.id, label: u.label, at: Date.now(), total: codes.length, rows };
  if (rows.length) saveScanCache(u.id, payload);
  return { ...payload, fromCache: false };
}

/** Piyasa genişlik özeti (Yükselen / Düşen / Yatay / Tavan / Taban). */
export function scanBreadth(rows = []) {
  let up = 0, down = 0, flat = 0, tavan = 0, taban = 0;
  for (const r of rows) {
    if (r.gunluk == null || Math.abs(r.gunluk) < 0.05) flat++;
    else if (r.gunluk > 0) up++;
    else down++;
    if (r.isTavan) tavan++;
    if (r.isTaban) taban++;
  }
  return { total: rows.length, up, down, flat, tavan, taban };
}

/** Hazır görünüm + özel indikatör filtresi uygular ve mantıklı sıralar. */
export function filterScanRows(rows = [], preset = 'all', custom = {}) {
  const minRsi = custom.minRsi === '' || custom.minRsi == null ? null : Number(custom.minRsi);
  const maxRsi = custom.maxRsi === '' || custom.maxRsi == null ? null : Number(custom.maxRsi);
  const minVol = custom.minVol === '' || custom.minVol == null ? null : Number(custom.minVol);
  const minScore = custom.minScore === '' || custom.minScore == null ? null : Number(custom.minScore);

  let out = rows.filter((r) => {
    if (minRsi != null && (r.rsi14 == null || r.rsi14 < minRsi)) return false;
    if (maxRsi != null && (r.rsi14 == null || r.rsi14 > maxRsi)) return false;
    if (minVol != null && (r.hacimKati == null || r.hacimKati < minVol)) return false;
    if (minScore != null && (r.skor == null || r.skor < minScore)) return false;
    return true;
  });

  if (preset === 'gainers') out = [...out].sort((a, b) => (b.gunluk ?? -999) - (a.gunluk ?? -999));
  else if (preset === 'losers') out = [...out].sort((a, b) => (a.gunluk ?? 999) - (b.gunluk ?? 999));
  else if (preset === 'volume') out = out.filter((r) => (r.hacimKati ?? 0) >= 1.5).sort((a, b) => (b.hacimKati ?? 0) - (a.hacimKati ?? 0));
  else if (preset === 'score') out = out.filter((r) => (r.skor ?? 0) >= 65).sort((a, b) => (b.skor ?? 0) - (a.skor ?? 0));
  else if (preset === 'oversold') out = out.filter((r) => r.rsi14 != null && r.rsi14 < 35).sort((a, b) => a.rsi14 - b.rsi14);
  else if (preset === 'overbought') out = out.filter((r) => r.rsi14 != null && r.rsi14 > 70).sort((a, b) => b.rsi14 - a.rsi14);
  else if (preset === 'ema') out = out.filter((r) => r.emaBull === true).sort((a, b) => (b.skor ?? 0) - (a.skor ?? 0));
  else if (preset === 'squeeze') out = out.filter((r) => r.sikisma).sort((a, b) => (a.bollingerGenislik ?? 99) - (b.bollingerGenislik ?? 99));
  else out = [...out].sort((a, b) => (b.skor ?? -1) - (a.skor ?? -1));
  return out;
}

/** Kullanıcının mesajının toplu hisse tarama / fırsat seçimi isteği olup olmadığını algılar. */
export function isScannerQuery(text) {
  const t = plain(text);
  const mentionsMarket = /bist\s*(30|50)|tara|tarama|firsat|en iyi.*hisse|hangi hisse|hisse.*(sec|oner|bul|filtre)|tavan|dip yapan|asiri satim|sikisan|hacim.*patlama|indikator filtre/.test(t);
  const mentionsPick = /(bul|sec|oner|listele|tara|filtre|goster|hangi)/.test(t);
  return mentionsMarket && mentionsPick;
}

/** Kullanıcı sorusundan hedef evreni (`bist30` | `bist50`) çıkarır. */
export function detectUniverse(text) {
  return /bist\s*50|50\s*hisse/.test(plain(text)) ? 'bist50' : 'bist30';
}

/** AI'a gönderilecek ilk 10–12 doğrulanmış adayı seçer (sıfır halüsinasyon!). */
export function shortlistForAi(rows, text = '', limit = 12) {
  const t = plain(text);
  let pool = [...rows];
  if (/asiri satim|rsi.*dusuk|ucuz|dip/.test(t)) {
    pool.sort((a, b) => (a.rsi14 ?? 99) - (b.rsi14 ?? 99) + ((b.hacimKati ?? 0) - (a.hacimKati ?? 0)) * 5);
  } else if (/tavan|yukselen|momentum|en guclu|ralli/.test(t)) {
    pool.sort((a, b) => (b.gunluk ?? -99) - (a.gunluk ?? -99));
  } else if (/hacim/.test(t)) {
    pool.sort((a, b) => (b.hacimKati ?? 0) - (a.hacimKati ?? 0));
  } else if (/sikis|bollinger|kirilim/.test(t)) {
    pool.sort((a, b) => (a.bollingerGenislik ?? 99) - (b.bollingerGenislik ?? 99));
  } else {
    pool.sort((a, b) => (b.skor ?? 0) - (a.skor ?? 0) + ((b.hacimKati ?? 0) * 6));
  }
  return pool.slice(0, limit).map((r) => ({
    kod: r.code,
    ad: r.name,
    fiyat: r.fiyat,
    g1: r.gunluk,
    a1: r.ay,
    rsi14: r.rsi14,
    hacimKati: r.hacimKati,
    emaBull: r.emaBull,
    bollingerGenislik: r.bollingerGenislik,
    sikisma: r.sikisma,
    skor: r.skor,
    yapi: r.yapiYon,
    destek: r.destek,
    direnc: r.direnc,
    destekUzaklikPct: r.destekUzaklik,
  }));
}

export const PICKER_SYSTEM = `Sen kıdemli bir BIST kantitatif tarama analistisin. Sana YALNIZCA gerçek mumlardan hesaplanmış filtrelenmiş aday listesi (ADAYLAR) verilecek.
Görev:
- Kullanıcının kriterine en uygun EN FAZLA 5 hisseyi seç (rakam uydurma, sadece listedeki kod ve sayıları kullan!).
- Yanıtını önce kısa (1–2 cümle) genel piyasa gözlemi, sonra SADECE şu JSON bloğuyla döndür:
\`\`\`json
{"picks":[{"code":"THYAO","reason":"Kısa teknik gerekçe (gerçek RSI/hacim/skorla)","level":"Destek 328 / Direnç 345","risk":"Kısa risk notu"}]}
\`\`\`
Kesinlikle ADAYLAR dışından kod uydurma! Yatırım tavsiyesi olmadığını tek cümleyle belirt.`;
