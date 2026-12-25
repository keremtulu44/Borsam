// Borsam MCP Worker & Android App sürüm / şema / derleme meta verisi (P3).
export const APP_VERSION = '7.2.0';
export const WORKER_VERSION = '7.2.0';
export const APP_BUILD = 10;
export const SCHEMA_VERSION = '2026-12-25.v2';
export const MIN_COMPAT_APP_VERSION = '7.0';

export const RELEASE_NOTES = {
  p0: 'Ekran koordinatlı (bar→x, price→y) vektörel diyagonal çizim katmanı (line, arrow, channel, fib, scenario, path, note) ve aynı kare piksel/nesne doğrulaması (verified:true|false, phoneRenderConfirmed yalnız verified:true iken).',
  p1: 'draw_layer("plan") uzun/kısa örnek senaryo çizimi + görünür alan kırpması + no_pattern; B1 bulut-telefon birebir zoneSet (zoneId); kapalı BIST seansında sahte stale giderildi + ageMs eklendi.',
  p2: 'Aktif timeframe barsAvailable doğrulaması ve yanıt alanı; eksik channel için needs_from_to_through + hint + örnek payload.',
  p3: 'Ayrı version, workerVersion, appVersion, build, schemaVersion, changelog, releaseNotes alanları /health, initialize, get_market_status, get_phone_status ve /openapi.json uçlarında.',
  audit: 'Android gradle.properties + wrapper geri yüklendi, open_asset TF bar bekleme, MCP imleç animasyonu iptali, barSpanMs hafta sonu düzeltmesi, e.message koruması, PhoneRelay ping->pong RTT/saat sapması takibi.',
};

export const CHANGELOG = [
  {
    version: '7.2.0',
    build: APP_BUILD,
    schemaVersion: SCHEMA_VERSION,
    date: '2026-12-25',
    summary: '2. tur dış doğrulama P0–P3 ve tam kod tabanı denetimi düzeltmeleri.',
    changes: [
      'P0: Ekran koordinatlı (bar→x, price→y) vektörel diyagonal çizim katmanı (line, arrow, channel, fib, scenario, path, note) ve aynı kare piksel/nesne doğrulaması (verified:true|false, phoneRenderConfirmed yalnız verified:true iken).',
      'P0: note türü sessiz render_failed hatası giderildi; arrow için arrowRight:true ve zIndex mum üstü (10000) zorunlu kılındı.',
      'P1: draw_layer("plan") uzun/kısa örnek senaryo çizimi, görünür alan kırpması ve Türkçe no_pattern tespiti düzeltildi.',
      'P1: B1 draw_layer("destek") bulut get_full_analysis.supportResistance ile birebir aynı zoneSet verisini çizer ve zones:[{side,low,high,touches,zoneId}] döner; timeframe desteği eklendi.',
      'P1: Kapalı seans (BIST kapalı / hafta sonu) için stale yanlış pozitifi giderildi; ageMs eklendi; barSpanMs medyan aralığı kullanılır.',
      'P2: draw_custom_sketch için aktif timeframe barsAvailable şema/yanıt alanlarına eklendi; channel eksik nokta hatası needs_from_to_through + örnek payload döner.',
      'P3: Ayrı version, appVersion, schemaVersion, build, changelog alanları /health, initialize, get_phone_status ve /openapi.json uçlarına eklendi.',
    ],
  },
  {
    version: '7.1.0',
    build: 9,
    schemaVersion: '2026-12-24.v1',
    date: '2026-12-24',
    summary: '1. tur dış doğrulama A1–E4 tutarlılık ve regresyon kapısı.',
    changes: [
      'Tek zoneSet ve 220 mum serisi, skor clamp/penalty, yer tutucu bar temizliği, ortak meta zarfı, temiz görünüm (clean) katmanı.',
    ],
  },
];

export function versionInfo(extra = {}) {
  return {
    version: WORKER_VERSION,
    workerVersion: WORKER_VERSION,
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    build: APP_BUILD,
    minCompatAppVersion: MIN_COMPAT_APP_VERSION,
    changelog: CHANGELOG,
    releaseNotes: RELEASE_NOTES,
    ...extra,
  };
}
