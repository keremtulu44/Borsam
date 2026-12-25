// Borsam Android/Web istemci sürüm sabitleri (P3).
export const APP_VERSION = '7.4.0';
export const APP_BUILD = 12;
export const SCHEMA_VERSION = '2026-12-25.v4';
export const RELEASE_NOTES = {
  v74p0: 'Sessiz varsayılan yok: geçersiz timeframe/universe/preset açık hata döner. Çizimde piksel doğrulaması (ekran dışı Canvas2D), level için sağ eksende fiyat etiketi, bölgelerde %22 dolgu + ince kenar, rozet metni WCAG AA kontrastıyla çizilir.',
  v74p1: 'drawn/drawnNow ile canvasObjects ayrı sayaçlar; span (viewport/visible/candles) ve labelAnchor (axis/inside/auto) sıkı doğrulanır, dejenere geometri reddedilir; senaryo kutusu etiketleri çakışmadan yerleşir; capture metası viewport + ageThresholdMs taşır; tarama şeffaflığı (presetConfig, scoreBreakdown, tieGroup).',
  p0: 'TEK MOTOR: görünür ikinci çizim katmanı kaldırıldı; her öğe tek Vela nesnesi + kendi native etiketi (1 öğe = 1 geometri + 1 etiket, drawn == items.length).',
  p1: 'tradePlan (uzun/kısa örnek senaryo + noPattern), zoneSet deterministik zoneId, kapalı BIST seansında stale:false + ageMs.',
  p2: 'Sıkı doğrulama: labelPosition yalnız start|mid|end, bar indeksi gerçek aralıkla, zone gerçek fiyatlar; zaman dilimi 15m/1h/4h kısa yazımları; get_phone_status canlı tf döner.',
  p3: 'Ayrı version, workerVersion, appVersion, build, schemaVersion, releaseNotes gözlemlenebilirliği.',
  audit: 'open_asset TF bar bekleme, DrawCursor.clear() animasyon iptali, barSpanMs hafta sonu düzeltmesi, PhoneRelay RTT/saat sapması.',
};
