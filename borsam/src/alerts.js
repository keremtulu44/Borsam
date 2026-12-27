// Yerel fiyat alarmları (TradingView/Midas tarzı): saf kurallar, UI main.js'te.
// Alarm tek seferliktir: tetiklenince listeden düşer, kullanıcı isterse yenisini kurar.

const validCondition = (condition) => condition === 'above' || condition === 'below';
const newAlertId = () => `al_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function makeAlert({ assetId, condition, price }) {
  const id = String(assetId ?? '').trim();
  const p = Number(price);
  if (!id || !validCondition(condition) || !Number.isFinite(p) || p <= 0) return null;
  return { id: newAlertId(), assetId: id, condition, price: p, createdAt: Date.now() };
}

/** Bulut yedeğinden gelen alarmı da aynı kurallarla normalize eder; bozuk kayıtları sessizce kabul etmez. */
export function normalizeAlert(alert, { isAssetValid = () => true } = {}) {
  if (!alert || typeof alert !== 'object') return null;
  const assetId = String(alert.assetId ?? '').trim();
  const condition = alert.condition;
  const price = Number(alert.price);
  if (!assetId || !validCondition(condition) || !Number.isFinite(price) || price <= 0 || !isAssetValid(assetId)) return null;
  const base = makeAlert({ assetId, condition, price });
  const id = typeof alert.id === 'string' && alert.id.trim() ? alert.id.trim() : base.id;
  const createdAt = Number.isFinite(Number(alert.createdAt)) && Number(alert.createdAt) > 0 ? Number(alert.createdAt) : base.createdAt;
  return { ...base, id, createdAt };
}

export function isTriggered(alert, price) {
  const p = Number(price), threshold = Number(alert?.price);
  if (!alert || !validCondition(alert.condition) || !Number.isFinite(p) || p <= 0 || !Number.isFinite(threshold) || threshold <= 0) return false;
  return alert.condition === 'above' ? p >= threshold : p <= threshold;
}

/** Fiyat haritasına ({assetId: fiyat}) göre tetiklenenleri ayırır: {fired, remaining}. */
export function checkAlerts(alerts, prices = {}) {
  const fired = [], remaining = [];
  for (const a of alerts ?? []) {
    const p = prices[a.assetId];
    if (p != null && isTriggered(a, p)) fired.push({ ...a, seenPrice: +p });
    else remaining.push(a);
  }
  return { fired, remaining };
}

export const alertText = (a, nameOf) => {
  const arrow = a.condition === 'above' ? '≥' : '≤';
  return `Alarm: ${nameOf(a.assetId)} fiyatı ${a.price} seviyesine ulaştı (görülen: ${a.seenPrice}).`;
};

/** İki fiyat anlık görüntüsü arasında hızlı hareketleri bulur.
 *  prev/curr: {assetId: {price, change}} — günlük % değişimdeki fark eşiği aşanlar döner. */
export function bigMoves(prev, curr, { threshold = 2, cooldownMs = 30 * 60_000, lastNotified = {}, now = Date.now() } = {}) {
  const out = [];
  for (const [id, q] of Object.entries(curr ?? {})) {
    const p = prev?.[id];
    if (!p || q?.change == null || p.change == null) continue;
    const delta = q.change - p.change;
    if (Math.abs(delta) >= threshold && now - (lastNotified[id] ?? -Infinity) >= cooldownMs) {
      out.push({ assetId: id, from: p.change, to: q.change, delta: Math.round(delta * 100) / 100 });
    }
  }
  return out;
}
