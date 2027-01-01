// Varlık kataloğu: BIST hisseleri + altın/gümüş + döviz tek listede.
// Kimlik biçimi: "PIYASA:KOD"  (BIST:THYAO, EMTIA:GRAMALTIN, FX:USDTRY)
import SYMBOLS from './symbols.json' with { type: 'json' };

export const ONS_GRAM = 31.1034768; // 1 ons = 31,1034768 gram

const EXTRA = [
  { id: 'EMTIA:GRAMALTIN', code: 'GRAMALTIN', name: 'Gram Altın', kind: 'metal', market: 'EMTIA', yahoo: 'GC=F', synthetic: 'gram', currency: 'TRY', decimals: 2, unit: '₺/g', icon: 'altin' },
  { id: 'EMTIA:ONSALTIN', code: 'ONSALTIN', name: 'Ons Altın', kind: 'metal', market: 'EMTIA', yahoo: 'GC=F', currency: 'USD', decimals: 2, unit: '$/ons', icon: 'altin' },
  { id: 'EMTIA:GUMUS', code: 'GUMUS', name: 'Ons Gümüş', kind: 'metal', market: 'EMTIA', yahoo: 'SI=F', currency: 'USD', decimals: 3, unit: '$/ons', icon: 'gumus' },
  { id: 'FX:USDTRY', code: 'USDTRY', name: 'Dolar / TL', kind: 'currency', market: 'FX', yahoo: 'USDTRY=X', currency: 'TRY', decimals: 4, unit: '₺', icon: 'dolar' },
  { id: 'FX:EURTRY', code: 'EURTRY', name: 'Euro / TL', kind: 'currency', market: 'FX', yahoo: 'EURTRY=X', currency: 'TRY', decimals: 4, unit: '₺', icon: 'euro' },
];
export const EXTRA_ASSETS = EXTRA;

export const BIST_ASSETS = SYMBOLS.map(([ticker, name, type]) => ({
  id: `BIST:${ticker}`, code: ticker, name, kind: type, market: 'BIST', yahoo: `${ticker}.IS`, currency: 'TRY', decimals: 2, icon: 'hisse',
}));

export const ALL_ASSETS = [...EXTRA_ASSETS, ...BIST_ASSETS];
const byId = new Map(ALL_ASSETS.map((a) => [a.id, a]));
const byCode = new Map(ALL_ASSETS.map((a) => [a.code, a]));
const byYahoo = new Map(ALL_ASSETS.filter((a) => a.yahoo).map((a) => [a.yahoo.toUpperCase(), a]));
const byStorageKey = new Map(ALL_ASSETS.map((a) => [a.market === 'BIST' ? a.code : `${a.market}_${a.code}`, a]));

/**
 * "THYAO", "BIST:THYAO", "GRAMALTIN", "EMTIA:GRAMALTIN" -> varlık (bulunamazsa null).
 * Açık bir piyasa öneki başka bir piyasaya çözülmez: `BIST:USDTRY` bilinmeyen bir
 * varlık olarak kalır. Eski kayıtları onarmak için `normalizeAssetIds` ayrıca
 * bilinen legacy öneklere izin verir; genel sorgu fail-closed kalır.
 */
export function findAsset(q) {
  const raw = q && typeof q === 'object' ? (q.id ?? q.symbol ?? q.code) : q;
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return null;
  if (byId.has(s)) return byId.get(s);
  if (byYahoo.has(s)) return byYahoo.get(s);
  if (byStorageKey.has(s)) return byStorageKey.get(s);
  // Bilinmeyen/explicit market prefix'i sessizce başka piyasaya bağlama.
  if (s.includes(':')) return null;
  const bare = s.replace(/\.IS$/, '');
  if (byCode.has(bare)) return byCode.get(bare);
  if (byId.has(`BIST:${bare}`)) return byId.get(`BIST:${bare}`);
  return null;
}

const LEGACY_MARKET_PREFIX = /^(?:BIST|FX|EMTIA):/;

/**
 * Kalıcı liste/geri yükleme kayıtlarını tek canonical kimliğe çevirir.
 * Eski `BIST:USDTRY` gibi yanlış prefix'li kayıtlar bilinen prefix üzerinden
 * onarılır; bilinmeyen prefix ve bilinmeyen kodlar fail-closed olarak atılır.
 * Sıra ve tekrarsızlık korunur.
 */
export function normalizeAssetIds(values) {
  if (!Array.isArray(values)) return [];
  const out = [], seen = new Set();
  for (const value of values) {
    const raw = value && typeof value === 'object' ? (value.id ?? value.symbol ?? value.code) : value;
    if (raw == null) continue;
    const text = String(raw).trim().toUpperCase();
    let asset = findAsset(text);
    if (!asset && LEGACY_MARKET_PREFIX.test(text)) {
      asset = findAsset(text.slice(text.indexOf(':') + 1));
    }
    if (!asset || seen.has(asset.id)) continue;
    seen.add(asset.id);
    out.push(asset.id);
  }
  return out;
}
export const assetIdOf = (a) => (typeof a === 'string' ? (findAsset(a)?.id ?? a) : a.id);
/** Çizim saklama anahtarı: BIST'te eski hâliyle (yalnız kod), diğerlerinde PIYASA_KOD. */
export const storageKeyOf = (id) => {
  const a = findAsset(id);
  if (!a) return String(id).replace(':', '_');
  return a.market === 'BIST' ? a.code : `${a.market}_${a.code}`;
};

/** Türkçe metni küçük harf + ASCII'ye indirir (komut eşleştirmesi için). */
export function trPlain(s) {
  return String(s ?? '').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase()
    .replace(/[ışğüöçâîû]/g, (c) => ({ ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' }[c]));
}

// Yazıda geçen varlıkların takma adları (en uzun eşleşme önce gelsin diye sıralı aranır).
const ALIASES = [
  ['gram altin', 'EMTIA:GRAMALTIN'], ['gramaltin', 'EMTIA:GRAMALTIN'],
  ['ons altin', 'EMTIA:ONSALTIN'], ['altin ons', 'EMTIA:ONSALTIN'], ['ons gold', 'EMTIA:ONSALTIN'],
  ['ons gumus', 'EMTIA:GUMUS'], ['gumus ons', 'EMTIA:GUMUS'], ['silver', 'EMTIA:GUMUS'],
  ['usdtry', 'FX:USDTRY'], ['dolar tl', 'FX:USDTRY'], ['dolar kuru', 'FX:USDTRY'], ['dolar', 'FX:USDTRY'], ['usd', 'FX:USDTRY'],
  ['eurtry', 'FX:EURTRY'], ['euro tl', 'FX:EURTRY'], ['euro', 'FX:EURTRY'], ['eur', 'FX:EURTRY'],
  ['gumus', 'EMTIA:GUMUS'], ['altin', 'EMTIA:GRAMALTIN'], ['gram', 'EMTIA:GRAMALTIN'],
];

/** Metinde adı geçen (takma adla veya kodla) varlık kimlikleri, geçtiği sırayla. */
export function assetsMentioned(text) {
  const t = ` ${trPlain(text)} `;
  const found = [];
  const spans = [];
  for (const [alias, id] of ALIASES) {
    let i = t.indexOf(alias);
    while (i >= 0) {
      if (!spans.some(([a, b]) => i < b && a < i + alias.length)) spans.push([i, i + alias.length, id]);
      i = t.indexOf(alias, i + alias.length);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  for (const [, , id] of spans) if (!found.includes(id)) found.push(id);
  // Kod olarak yazılan BIST kodları ve bilinen kodlar
  for (const tok of String(text ?? '').toUpperCase().match(/[A-Z0-9]{3,8}/g) ?? []) {
    const a = findAsset(tok);
    if (a && a.market !== 'BIST' && !found.includes(a.id)) found.push(a.id);
  }
  return found;
}
export const assetAliasHit = (text) => assetsMentioned(text)[0] ?? null;

/** Fiyatı varlığın ondalık düzenine göre gösterin (altın/döviz dahil). */
export function fmtPrice(v, asset) {
  const d = asset?.decimals ?? 2;
  return Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
}
