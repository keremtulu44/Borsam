// Borsam fiyat alarmı sözleşmesi — TEK KAYNAK.
//
// Uygulama (borsam/src/alerts.js) alarmları burada tanımlı kurallarla kurar ve
// değerlendirir; Worker'ın Durable Object taraması (src/relay-do.js → sweepAlarms)
// BULUTA YEDEKLENMİŞ alarmları değerlendirirken aynı modülü kullanır.
//
// Denetim 2027-01-01 (W8): Worker tarafında kural elle yazılmıştı
// (`condition === 'above' ? >= : <=`) — yani 'above' olmayan HER şey 'below'
// sayılıyordu. Uygulamanın kabul etmediği bir kayıt yedeğe karışırsa bulut,
// kullanıcının alarmını ters yönde tetikleyip yedekten SİLİYORDU. Artık iki
// katman aynı değerlendiriciyi paylaşır ve tanınmayan koşul sessizce
// yorumlanmaz (kayıt yerinde kalır, `invalid` olarak raporlanır).
//
// Modül DOM, ağ veya Vela bağımlılığı taşımaz — kök ve uygulama testleri aynı
// dosyayı import edebilir (shared/approval-contract.js deseni).

export const ALERT_PROTOCOL_VERSION = '2027-01-01.a1';
export const ALERT_CONDITIONS = Object.freeze(['above', 'below']);

export const isValidAlertCondition = (condition) => ALERT_CONDITIONS.includes(condition);

const newAlertId = (now = Date.now(), random = Math.random) =>
  `al_${Number(now).toString(36)}${Math.random().toString(36).slice(2, 7)}${Math.floor(random() * 1296).toString(36)}`;

/**
 * Alarm kaydı üretir. Geçersiz girdide null döner (uygulama UI'ı bu null ile
 * "alarm kurulamadı" der; bulut tarafı da aynı elemeden geçer).
 */
export function makeAlert({ assetId, condition, price, now = Date.now(), id = null, random = Math.random } = {}) {
  const sym = String(assetId ?? '').trim();
  const p = Number(price);
  if (!sym || !isValidAlertCondition(condition) || !Number.isFinite(p) || p <= 0) return null;
  return {
    id: id && String(id).trim() ? String(id).trim() : newAlertId(now, random),
    assetId: sym,
    condition,
    price: p,
    createdAt: Number(now),
  };
}

/**
 * Depodan/bulut yedeğinden gelen kaydı normalize eder.
 * `isAssetValid` verilirse katalogda olmayan varlık reddedilir.
 * id/createdAt korunur (geriye uyumlu); bozuk kayıt null döner.
 */
export function normalizeAlert(alert, { isAssetValid = () => true, now = Date.now() } = {}) {
  if (!alert || typeof alert !== 'object') return null;
  const assetId = String(alert.assetId ?? '').trim();
  const price = Number(alert.price);
  if (!assetId || !isValidAlertCondition(alert.condition) || !Number.isFinite(price) || price <= 0) return null;
  if (!isAssetValid(assetId)) return null;
  const base = makeAlert({ assetId, condition: alert.condition, price, now });
  if (!base) return null;
  const id = typeof alert.id === 'string' && alert.id.trim() ? alert.id.trim() : base.id;
  const createdAt = Number.isFinite(Number(alert.createdAt)) && Number(alert.createdAt) > 0
    ? Number(alert.createdAt) : base.createdAt;
  return { ...base, id, createdAt };
}

/**
 * Tetiklenme tek kuraldır: 'above' → fiyat ≥ eşik, 'below' → fiyat ≤ eşik.
 * Tanınmayan koşul TETİKLENMEZ (varsayılan yok).
 */
export function isTriggered(alert, price) {
  const p = Number(price);
  const threshold = Number(alert?.price);
  if (!alert || !isValidAlertCondition(alert.condition)) return false;
  if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(threshold) || threshold <= 0) return false;
  return alert.condition === 'above' ? p >= threshold : p <= threshold;
}

/**
 * Fiyat haritasına göre ayırır: { fired, remaining, invalid }.
 *  - fired  : tetiklenenler (kayıt + seenPrice)
 *  - remaining: tetiklenmeyenler VE geçersiz kayıtlar (kullanıcı verisi korunur)
 *  - invalid: koşulu/eşiği tanınmayan kayıtlar (sessizce yorumlansın diye değil,
 *             raporlansın diye ayrı tutulur)
 */
export function checkAlerts(alerts, prices = {}) {
  const fired = [];
  const remaining = [];
  const invalid = [];
  for (const alert of Array.isArray(alerts) ? alerts : []) {
    const valid = Boolean(alert) && isValidAlertCondition(alert?.condition)
      && Number.isFinite(Number(alert?.price)) && Number(alert.price) > 0
      && String(alert?.assetId ?? '').trim();
    if (!valid) {
      invalid.push(alert ?? null);
      remaining.push(alert);
      continue;
    }
    const seen = prices?.[alert.assetId];
    if (seen != null && isTriggered(alert, seen)) fired.push({ ...alert, seenPrice: +seen });
    else remaining.push(alert);
  }
  return { fired, remaining, invalid };
}

/** Alarm olayı: bulut yedeğinde saklanan, uygulamada "Kaçırılmış Alarmlar"da okunan kayıt. */
export function alarmEvent(alert, seenPrice, at = new Date().toISOString()) {
  return {
    id: alert?.id ?? `${alert?.assetId}:${alert?.condition}:${alert?.price}`,
    assetId: alert?.assetId ?? null,
    condition: alert?.condition ?? null,
    price: alert?.price ?? null,
    seenPrice: seenPrice ?? null,
    at,
  };
}

/** Kullanıcıya gösterilecek tek satır (uygulama ve bulut aynı metni üretir). */
export function alertText(alert, nameOf = (id) => id) {
  const arrow = alert?.condition === 'below' ? '≤' : '≥';
  return `🔔 Alarm: ${nameOf(alert?.assetId)} fiyatı ${arrow} ${alert?.price} seviyesine ulaştı (görülen: ${alert?.seenPrice}).`;
}
