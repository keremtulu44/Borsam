// Borsam MCP Worker & Android App sürüm / şema / derleme meta verisi (P3).
export const APP_VERSION = '7.4.0';
export const WORKER_VERSION = '7.4.0';
export const APP_BUILD = 12;
export const SCHEMA_VERSION = '2026-12-25.v4';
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
    version: '7.4.0',
    build: APP_BUILD,
    schemaVersion: SCHEMA_VERSION,
    date: '2026-12-25',
    summary: 'Sertleştirme: sessiz varsayılana düşme bitti (timeframe/universe/preset), çizim doğrulaması piksel tabanlı, sayaçlar ve etiketler yeniden tanımlandı, tarama şeffaflaştı.',
    changes: [
      'P0 BOR-01: Geçersiz timeframe ok:false + reason:invalid_enum + code:invalid_timeframe + allowed listesi döner; 15m/1h/4h/1d/15dk/1sa kısa yazımları kanonik değere normalize edilir, yanıtta timeframe + timeframeRequested.',
      'P0 BOR-02: Geçersiz universe sessizce bist30a düşmez; allowed:["bist30","bist50"] ile açık hata döner.',
      'P0 BOR-03/BOR-31: preset ve filtreler sıkı doğrulanır; taşan değerler filter_out_of_range uyarısıyla kelepçelenir ve uygulanan değer filtersApplied içinde görünür.',
      'P1 BOR-05: lastBarClosedAt artık gelecekte değil; günlük BIST barı 18:10 TR seans kapanışıyla kapanır (time+24s yok). Kestirim barCloseEstimated, gelecek kapanış barCloseInFuture + live_bar_close_in_future uyarısıyla işaretlenir.',
      'P1 BOR-04/BOR-06/BOR-38: Çizim doğrulaması gerçek piksel üzerinden (ekran dışı Canvas2D) yapılır; level çizgisi tam genişlik + sağ eksende fiyat pilli, bölgeler %22 dolgu + üst/alt ince çizgi ile çizilir. Rozet zemini %92 opak, metin rengi WCAG AA kontrastına göre otomatik seçilir.',
      'P1 BOR-07: drawn ve drawnNow (bu çağrıda çizilen) ile canvasObjects (tuvalde duran toplam nesne) ayrı sayaçlardır; draw_layer ve draw_custom_sketch yanıtlarında birlikte döner.',
      'P1 BOR-08/BOR-41: span alanı viewport|visible|candles|bar sayısı olarak doğrulanır (geçersizse invalid_span); aynı bar ve fiyata düşen noktalar degenerate_geometry ile sessizce çizildi sayılmaz.',
      'P1 BOR-09: labelAnchor yalnız axis|inside|auto (geçersizse invalid_label_anchor + allowed); etiketler 40 karakterle sınırlıdır.',
      'P1 BOR-10/BOR-40: maxLines 1..3 aralığına kelepçelenir; note için label zorunludur ve boş etiket anlamsız Not yazısı üretmez.',
      'P1 BOR-24: çizim ve kare yanıtlarında barIndexBase:phone, barsAvailableMeaning, firstBarTime/lastBarTime döner; bulut serisi barIndexBase:cloud ile ayrılır.',
      'P1 BOR-26: capture_chart_image metası viewport {firstBarTime,lastBarTime,firstBarIndex,lastBarIndex,barsVisible,minPrice,maxPrice,barIndexBase} ve ageThresholdMs taşır; pan/zoom kayması ölçülebilir.',
      'P1 BOR-37: senaryo kutusunda hedef/giriş/stop etiketleri sol hizalı ve dikey kaydırmalı yerleştirilir; kâr/zarar bölgeleri TradingView tarzında doldurulur.',
      'P1 BOR-27/BOR-28/BOR-29/BOR-30/BOR-35: tarama presetleri gerçek filtre olarak çalışır (gainers/losers), presetConfig eşikleri yanıtta açıktır, skor modeli scoreBreakdown{baseline,parts,penalty,cap,raw}+capReason ile şeffaflaşır, eşit skorlar tieGroup ile döner, scan_bist timeframe alır.',
      'P1 BOR-32/BOR-33: islemSenaryosu yon + invalidation + riskOdulHedef alanlarını taşır; bölge genişliği ≤1,2×ATR ile sınırlanır, aşarsa lowConfidenceZone + originalLow/originalHigh döner.',
      'P2 BOR-13/BOR-14/BOR-15/BOR-16/BOR-18/BOR-19/BOR-20/BOR-22/BOR-25/BOR-34: barsAvailable anlamları (seriesLength/returned/loadedBars) ayrıldı, zoneId zaman dilimi öneki taşır, tek scoringProfile kimliği (full-v2 + legacyProfile), barTimestampConvention, price SAYI kalır + priceInfo{live,lastClosedBar}, trend bandı minimum eşiği, seans/dilim duyarlı staleReason, matched+returned sayıları.',
      'P2 BOR-12/BOR-23: llms.txt/llms-full.txt her çizim türü için çalışan örnek, tarama satır şeması, barsAvailable anlam sözlüğü, skor modeli + cap, preset eşikleri ve zaman tabanlı koordinat tavsiyesi ile güncellendi.',
      'P2 DRAW-01: çizim araçları @napi-rs/canvas ile GERÇEK tuvale çizilip piksel/kontrast ölçümüyle doğrulanır (her tür için PNG artefaktı üretilir).',
    ],
  },
  {
    version: '7.3.0',
    build: APP_BUILD,
    schemaVersion: SCHEMA_VERSION,
    date: '2026-12-25',
    summary: 'Çizim katmanı tek motora indirildi; yıkıcı olmayan çizim yaşam döngüsü, sıkı doğrulama ve tutarlı quote/candle sözleşmesi.',
    changes: [
      'P0: Çift renderer kaldırıldı (görünür #borsam-vector-canvas → ekran dışı doğrulama tuvali). 1 öğe = 1 Vela nesnesi + native etiket; drawn == items.length; pan/zoom kayması ve +230px etiket ofseti bitti.',
      'P0: time tabanlı zone artık verilen GERÇEK iki fiyatı kullanır (335,75–337,25 isteği 335,57–335,93 çizmiyordu); low/high alanları da desteklenir.',
      'P0: bar koordinatı canlandı — ham bar indeksi ve son bardan göreli barsBack/barsForward çalışır; out_of_range hatası barsAvailable + validRange döner.',
      'P0: get_quote artık get_candles ile aynı seriden okur (canlı günlük bar dahil), asOf = son bar zamanı, lastBarClosedAt ayrı alan.',
      'P1: ok = (rendered > 0); "hepsi doğrulandı" ayrı verified alanı. {ok:false, drawn:8} çelişkisi bitti.',
      'P1: Yıkıcı olmayan çizim: draw_custom_sketch varsayılan append:true, öğe id leri döner; yeni list_drawings / delete_drawings / undo_drawing; clear_drawings(ids) seçmeli.',
      'P1: destek katmanı örtüşen bölgeleri tek banda birleştirir (E2); anlamsız "Not" etiketleri kaldırıldı.',
      'P2: labelPosition yalnız start|mid|end, geçersiz değer allowed listesiyle reddedilir ve Vela place ile gerçek görsel etki yapar.',
      'P2: open_asset(15) sonrası get_phone_status canlı timeframe döner; geçiş hedefi requestedTimeframe, süre boyunca timeframeSwitching:true.',
      'P2: get_scorecard total + components alanlarını dolu döner; her MCP yanıtında workerVersion/appVersion/schemaVersion.',
    ],
  },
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
