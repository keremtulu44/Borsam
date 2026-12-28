// Grafik transaction/proposal kapsamı ile localStorage anahtarı arasındaki tek eşleme.
// Mantıksal kapsam canonical asset id kullanır; eski çizim kayıtları korunur.
import { ALL_ASSETS, findAsset, storageKeyOf } from './assets.js';
import { normalizeTimeframe } from '../../shared/approval-contract.js';

const BY_ID = new Map(ALL_ASSETS.map((asset) => [asset.id, asset]));
const BY_STORAGE_KEY = new Map(ALL_ASSETS.map((asset) => [storageKeyOf(asset.id), asset.id]));
const BY_YAHOO = new Map(ALL_ASSETS.filter((asset) => asset.yahoo).map((asset) => [asset.yahoo.toUpperCase(), asset.id]));

/**
 * "THYAO", "BIST:THYAO", "USDTRY", "FX:USDTRY" ve eski "FX_USDTRY"
 * biçimlerini aynı canonical asset id'ye çevirir. Bilinmeyen açık prefix'i
 * başka bir piyasaya varsayılan olarak bağlamaz; fail-closed kalır.
 */
export function canonicalAssetId(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw || raw === 'UNKNOWN') return raw;
  const explicit = BY_ID.get(raw);
  if (explicit) return explicit.id;
  const yahooId = BY_YAHOO.get(raw);
  if (yahooId) return yahooId;
  if (raw.includes(':')) return raw;
  const asset = findAsset(raw) ?? (BY_STORAGE_KEY.has(raw) ? BY_ID.get(BY_STORAGE_KEY.get(raw)) : null);
  if (asset) return asset.id;
  return `BIST:${raw}`;
}

/** Scope'u kaybetmeden symbol/timeframe parçalarına ayırır. */
export function splitScopeKey(scope) {
  const text = String(scope ?? '').trim();
  const index = text.lastIndexOf('#');
  if (index < 1) return { symbol: text, timeframe: null };
  return { symbol: text.slice(0, index), timeframe: text.slice(index + 1) };
}

/** Legacy scope'ları canonical PIYASA:KOD#TF biçimine çevirir. */
export function canonicalScopeKey(scope = '', fallback = {}) {
  const parts = splitScopeKey(scope);
  const symbol = parts.symbol || fallback.symbol || 'UNKNOWN';
  const timeframe = parts.timeframe || fallback.timeframe || 'D';
  return `${canonicalAssetId(symbol)}#${normalizeTimeframe(timeframe)}`;
}

/** Canonical scope'tan symbol ve normalized timeframe üretir. */
export function scopeDetails(scope = '', fallback = {}) {
  const scopeKey = canonicalScopeKey(scope, fallback);
  const parts = splitScopeKey(scopeKey);
  return {
    scopeKey,
    symbol: canonicalAssetId(parts.symbol),
    timeframe: normalizeTimeframe(parts.timeframe),
  };
}

/** Eski localStorage anahtarını koruyan fiziksel scope anahtarı. */
export function storageScopeKey(scope = '') {
  const details = scopeDetails(scope);
  return `${storageKeyOf(details.symbol)}#${details.timeframe}`;
}
