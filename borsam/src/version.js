// Borsam Android/Web istemci sürüm sabitleri (P3).
export const APP_VERSION = '7.3.0';
export const APP_BUILD = 11;
export const SCHEMA_VERSION = '2026-12-25.v3';
export const RELEASE_NOTES = {
  p0: 'TEK MOTOR: görünür ikinci çizim katmanı kaldırıldı; her öğe tek Vela nesnesi + kendi native etiketi (1 öğe = 1 geometri + 1 etiket, drawn == items.length).',
  p1: 'tradePlan (uzun/kısa örnek senaryo + noPattern), zoneSet deterministik zoneId, kapalı BIST seansında stale:false + ageMs.',
  p2: 'Sıkı doğrulama: labelPosition yalnız start|mid|end, bar indeksi gerçek aralıkla, zone gerçek fiyatlar; zaman dilimi 15m/1h/4h kısa yazımları; get_phone_status canlı tf döner.',
  p3: 'Ayrı version, workerVersion, appVersion, build, schemaVersion, releaseNotes gözlemlenebilirliği.',
  audit: 'open_asset TF bar bekleme, DrawCursor.clear() animasyon iptali, barSpanMs hafta sonu düzeltmesi, PhoneRelay RTT/saat sapması.',
};
