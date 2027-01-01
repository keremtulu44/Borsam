// Yerel fiyat alarmları (TradingView/Midas tarzı): saf kurallar, UI main.js'te.
// Alarm tek seferliktir: tetiklenince listeden düşer, kullanıcı isterse yenisini kurar.
//
// DENETİM 2027-01-01 (W8): koşul/kayıt kuralları shared/alert-contract.js'e taşındı.
// Bulut tarafı (Worker Durable Object → sweepAlarms) yedeklenmiş alarmları aynı
// modülle değerlendirir; böylece "uygulamanın kurmadığı bir koşul bulutta ters
// yönde tetiklenir" sınıfı hata kapalı tutulur. Parite testi:
// borsam/test/alert-parity.test.mjs
import {
  ALERT_CONDITIONS, ALERT_PROTOCOL_VERSION, alertText as sharedAlertText,
  checkAlerts as sharedCheckAlerts, isTriggered as sharedIsTriggered,
  isValidAlertCondition, makeAlert as sharedMakeAlert, normalizeAlert as sharedNormalizeAlert,
} from '../../shared/alert-contract.js';

export { ALERT_CONDITIONS, ALERT_PROTOCOL_VERSION, isValidAlertCondition };

export const makeAlert = (input) => sharedMakeAlert({ ...input, now: input?.now ?? Date.now() });

/**
 * Bulut yedeğinden gelen alarmı da aynı kurallarla normalize eder; bozuk kayıtları
 * sessizce kabul etmez.
 */
export const normalizeAlert = (alert, options = {}) => sharedNormalizeAlert(alert, {
  now: options?.now ?? Date.now(),
  isAssetValid: options?.isAssetValid,
});

export const isTriggered = sharedIsTriggered;

/** Fiyat haritasına ({assetId: fiyat}) göre tetiklenenleri ayırır: {fired, remaining, invalid}. */
export const checkAlerts = sharedCheckAlerts;

export const alertText = (a, nameOf) => sharedAlertText(a, nameOf);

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
