// Yapay zekâ olmadan anlaşılan Türkçe komutlar.
import { findSymbol } from './yahoo.js';
import { assetsMentioned } from './assets.js';

export const plain = (s) => s.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase()
  .replace(/[ışğüöçâîû]/g, (c) => ({ ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' })[c]);

// Gündelik kelimeyle çakışan hisse kodları yalnızca BÜYÜK harfle yazılınca hisse sayılır.
const WORDS = new Set(['marka', 'lider', 'metro', 'konya', 'derim', 'karel', 'adel', 'sanel', 'ulker', 'goknr', 'tezol', 'bizim', 'gunes', 'hedef', 'pasif', 'aktif', 'kanal', 'trend', 'yatay', 'temiz']);

const DRAW = [
  ['destek', /deste[kg]|direnc/], ['trend', /trend/], ['kanal', /kanal/], ['fibonacci', /fibo?|fibonacci/],
  ['yapi', /piyasa yapisi|yapiyi|(?<!ikili )tepe.*dip|tepeler/], ['formasyon', /formasyon|ucgen|\bkama\b|\bobo\b|\btobo\b|omuz bas|ikili (tepe|dip)/], ['bosluk', /fvg|bosluk|boslug/], ['orderblock', /order ?blo[ck]|\bob\b|emir blog/],
  ['likidite', /likidite/], ['plan', /senaryo|islem plan|giris.*(stop|hedef)|stop.*hedef/],
];
const FRAME = [
  ['240', /\b4 ?(saat|sa\b|h\b)/], ['120', /\b2 ?saat/], ['60', /\b1 ?saat|\bsaatlik/], ['30', /\b30 ?(dk|dak)/], ['15', /\b15 ?(dk|dak)/],
  ['5', /\b5 ?(dk|dak)/], ['1', /\b1 ?(dk|dak)/], ['D', /\bgunluk/], ['W', /\bhaftalik/], ['M', /\baylik/],
];
export const INDICATORS = [
  ['rsi', 'RSI', /\brsi\b/], ['macd', 'MACD', /\bmacd\b/], ['bollinger-bands', 'Bollinger Bantları', /bollinger/], ['vwap', 'VWAP', /\bvwap\b/],
  ['supertrend', 'SuperTrend', /super ?trend/], ['ichimoku-cloud', 'Ichimoku', /ichimoku|icimoku/], ['stochastic', 'Stokastik', /stoka|stoch/],
  ['average-true-range', 'ATR', /\batr\b/], ['average-directional-index', 'ADX', /\badx\b/], ['on-balance-volume', 'OBV', /\bobv\b/], ['commodity-channel-index', 'CCI', /\bcci\b/], ['money-flow-index', 'MFI', /\bmfi\b/],
  ['vpvr', 'Hacim profili', /hacim profil/], ['parabolic-sar', 'Parabolik SAR', /parabolik|\bsar\b/],
];
const WRITE = /(indikator|gosterge|strateji|script)\w* (yaz|olustur|yap|kodla|hazirla)|\bpine\b|\bkod(u|unu)? yaz/;
const SKETCH = /(hisseye|kendine|buna) ozel ciz|yapay zeka\w* (ile )?ciz|kendin ciz|(gordugun|onemli gordugun)\w*.*(ciz|isaretle|goster)|serbest ciz/;
const QUESTION = /yorum|analiz|neden|nasil|nedir|ne dusun|ne olur|acikla|anlat|\?|sence|mantikli|alinir|satilir|tahmin|haber|ozetle|karsilastir|strateji|indikator\w* (yaz|olustur|yap)|kod/;

/** Metni eylemlere çevirir. `ask`: ayrıca yorum/soru içeriyor mu. */
export function parse(text) {
  let t = ` ${plain(text)} `;
  const actions = [], negative = /kaldir|\bsil\b|cikar|gizle/.test(t);

  // Piyasa özeti: "piyasayı özetle", "bugün piyasalar nasıl"
  if (/piyasa\w* (ozet|durum)|piyasalar.? (nasıl|nasil|ozet)|gunun ozeti|bugun piyasada/.test(t)) {
    return { actions: [{ type: 'market_summary' }], ask: true, market: true };
  }
  const preAsset = () => {
    const alias = assetsMentioned(text)[0];
    if (alias) return { type: 'asset', id: alias };
    for (const w of text.split(/[^^\p{L}\p{N}]+/u).filter(Boolean)) {
      const s2 = findSymbol(plain(w));
      if (s2 && /^[a-z0-9]{4,6}$/.test(plain(w)) && (w === w.toUpperCase() || !WORDS.has(plain(w)))) return { type: 'symbol', ticker: s2.ticker };
    }
    return null;
  };
  if (/\bskoru?\b|\bskorum\b|teknik (kart|skor)|gorunum skoru/.test(t)) {
    const pre = preAsset();
    return { actions: [...(pre ? [pre] : []), { type: 'scorecard' }], ask: true, scorecard: true };
  }
  if (/toplu (ozet|analiz)|hepsini ozet|takip listemi (ozet|analiz et)|butun varliklari (ozet|karsilastir)/.test(t)) {
    return { actions: [{ type: 'bulk_summary' }], ask: true, bulk: true };
  }
  if (/coklu zaman|mtf|zaman dilim\w* (ozet|karsilastir)|tum zamanlar/.test(t)) {
    const pre = preAsset();
    return { actions: [...(pre ? [pre] : []), { type: 'mtf' }], ask: true, mtf: true };
  }
  // Varlık takma adları: "altın aç", "dolar günlük", "gümüşe destek çiz"
  const mentioned = assetsMentioned(text);
  // "30 altına inince indikatör yaz" gibi kod isteklerinde 'altın' varlık değildir.
  if (mentioned.length && !actions.some((a) => a.type === 'symbol') && !WRITE.test(t)) {
    actions.push({ type: 'asset', id: mentioned[0] });
    t = t.replace(/gram altin|ons altin|altin ons|ons gumus|gumus ons|usdtry|eurtry|dolar tl|dolar kuru|euro tl|altin|gumus|dolar|euro|gram|usd|eur/g, ' ');
  }

  if (/\bbist ?-?100\b|\bxu100\b/.test(t)) text = 'XU100 ' + text.replace(/bist ?-?100/i, '');
  else if (/\bbist ?-?30\b/.test(t)) text = 'XU030 ' + text.replace(/bist ?-?30/i, '');
  t = t.replace(/\bbist ?-?(100|30)\b/, ' ');
  const tokens = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const [i, w] of tokens.entries()) {
    const low = plain(w), s = findSymbol(low);
    if (!s || !/^[a-z0-9]{4,6}$/.test(low)) continue;
    const upper = w === w.toUpperCase();
    if (!upper && (WORDS.has(low) || (i > 0 && tokens.length > 4))) continue;
    actions.push({ type: 'symbol', ticker: s.ticker });
    t = t.replace(low, ' ');
    break;
  }

  // Kod isteğinde geçen "RSI" veya "21 EMA" bir ekleme komutu değildir.
  if (WRITE.test(t)) return { actions, ask: true };
  if (SKETCH.test(t)) return { actions, ask: true, sketch: true };

  // Hareketli ortalama: "50 günlük ortalama", "ema 20", "200 ho". Zaman diliminden önce ayıklanır.
  const MA = /\b(\d{1,3}) ?(?:gunluk|haftalik|periyot(?:luk)?|mumluk)? ?(ema|sma|(?:hareketli )?ortalama\w*)\b|\b(ema|sma|(?:hareketli )?ortalama\w*) ?(\d{1,3})\b/g;
  t = t.replace(MA, (_, a, k1, k2, b) => {
    const length = +(a ?? b), kind = (k1 ?? k2) === 'ema' ? 'EMA' : 'SMA';
    if (length > 1 && length <= 500) actions.push(negative ? { type: 'remove_indicator', id: 'moving-average' } : { type: 'indicator', id: 'moving-average', inputs: { maType: kind, length } });
    return ' ';
  });

  for (const [id, , re] of INDICATORS) if (re.test(t)) { actions.push({ type: negative ? 'remove_indicator' : 'indicator', id }); t = t.replace(re, ' '); }
  for (const [tf, re] of FRAME) if (re.test(t)) { actions.push({ type: 'timeframe', tf }); break; }

  const ask = QUESTION.test(t);
  const drawVerb = /ciz|goster|bul|isaretle|ekle|koy|kaldir|\bsil\b/.test(t);
  for (const [tool, re] of DRAW) if (re.test(t) && (drawVerb || !ask)) actions.push({ type: negative ? 'erase' : 'draw', tool });
  if (/temizle|hepsini (sil|kaldir)|cizimleri (sil|kaldir)/.test(t)) return { actions: [{ type: 'clear' }], ask: false };
  return { actions, ask };
}
