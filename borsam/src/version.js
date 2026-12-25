// Borsam Android/Web istemci sürüm sabitleri (P3).
export const APP_VERSION = '7.2.0';
export const APP_BUILD = 10;
export const SCHEMA_VERSION = '2026-12-25.v2';
export const RELEASE_NOTES = {
  p0: 'Ekran koordinatlı (bar→x, price→y) vektörel diyagonal çizim katmanı ve aynı kare piksel/nesne doğrulaması (verified:true|false).',
  p1: 'tradePlan (uzun/kısa örnek senaryo + noPattern), zoneSet deterministik zoneId, kapalı BIST seansında stale:false + ageMs.',
  p2: 'Aktif timeframe barsAvailable doğrulaması ve eksik kanal needs_from_to_through.',
  p3: 'Ayrı version, workerVersion, appVersion, build, schemaVersion, releaseNotes gözlemlenebilirliği.',
  audit: 'open_asset TF bar bekleme, DrawCursor.clear() animasyon iptali, barSpanMs hafta sonu düzeltmesi, PhoneRelay RTT/saat sapması.',
};
