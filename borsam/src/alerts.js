// Yerel fiyat alarmları (TradingView/Midas tarzı): saf kurallar, UI main.js'te.
// Alarm tek seferliktir: tetiklenince listeden düşer, kullanıcı isterse yenisini kurar.

export function makeAlert({ assetId, condition, price }) {
  const p = +price;
  if (!assetId || !['above', 'below'].includes(condition) || !(p > 0)) return null;
  return { id: `al_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, assetId: String(assetId), condition, price: p, createdAt: Date.now() };
}

export function isTriggered(alert, price) {
  if (price == null || !(+price > 0)) return false;
  return alert.condition === 'above' ? +price >= alert.price : +price <= alert.price;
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
