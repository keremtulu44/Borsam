// Borsam Android/Web istemci sürüm sabitleri (P3).
export const APP_VERSION = '7.9.0';
export const APP_BUILD = 22;
export const SCHEMA_VERSION = '2026-12-26.v7';
export const RELEASE_NOTES = {
  v790: 'Tam kontrol + görsel kontrol: ajan varlık/zaman dilimi/görünümü KENDİSİ değiştirir (open_asset ve set_viewport gezinme komutudur, onay kartı açmaz); Tam Kontrol izin profilinde çizim/silme/indikatör/replay mutasyonları da onay beklemeden uygulanır. Görsel kontrol: kontrast AA düzeltmeleri (koyu --down, açık tema CTA), mor gölge kalıntıları temizlendi, grafik analiz paleti matlaştırıldı, dokunma hedefleri 40/44 px, 10.5 px yazı tabanı, seçim çubuğu taşma/katman düzeltmesi.',
  v770: 'Veri zinciri + TV beslemesi: mum/kota artık Worker → TV → Yahoo → son iyi önbellek sırasıyla gelir (ETag ile 304 tasarrufu, tek-uçan-istek). Açılışta tek sağlık denetimi (sürüm uyumu + seans). Yeni: Analiz Kartı (skor bileşenleri, veri güveni, çoklu-TF kesişim, indikatör tablosu, kural geçmiş testi), Piyasalar\'da ☁ Bulut Taraması, varlık seçicide canlı bulut arama, Ajan Konsolu\'nda oturum özeti. Ayarlar\'dan Bulut Yedeği: izleme/alarmlar/Pine kütüphanesi worker\'da saklanır; uygulama kapalıyken tetiklenen alarmlar "Kaçırılmış Alarmlar"da listelenir.',
  v770approval: 'P0 async approval + Vela attribution: tüm izin profillerinde mutating MCP komutları kullanıcı onayı olmadan handler çalıştırmaz; full/Tam Kontrol profili de onay kartı/proposal akışını bypass edemez (v7.9 sürümünde politika değişti: Tam Kontrol artık onay beklemez, bkz. v790). Correlated status/result, TTL/socket fail-closed ve kısmi sonuç etiketleri korunur. Vela proje/NOTICE bağlantısı ve capture atfı eklendi; gerçek browser/Android runtime doğrulaması ve Pine ticari dağıtım onayı hâlâ gereklidir.',
  v761: 'Düzeltme: son fiyat çizgisi artık mum kapanışından ayrılmıyor (canlı-bar easing açılışta ve her boyamada kapatılıp eşitleniyor).',
  v76: 'MCP Özgürlük Paketi: ajan gözü (get_chart_state/set_viewport), replay kontrolü, indikatör yönetimi, run_pine/get_pine_output ile ajan Pine koşumu; ajan öğeleri "Ajan" rozetli ve açılışta pasif (tıklayınca aktifleşir). measure/highlight çizim türleri, capture thumb boyutu.',
  v75p0: 'Ajan Konsolu: MCP bağlantısı, RTT/saat sapması, izin profili, son araç çağrıları (süre + çizim doğrulaması), guardrail olayları ve oturum özeti tek ekranda.',
  v75p1: 'Ajan Sözleşmesi v7.5.0: sunucu aynı çağrıyı tekrar çalıştırmaz (dedupe), kör hata döngüsünü keser (stopRepeat), dakikalık bütçe uygular; her yanıt meta.transparency ve meta.budget taşır.',
  v75p2: 'Görsel erişilebilirlik: koyu temada ikincil metin kontrastı AA üstü, rozet yazıları büyütüldü, uzun günlük satırları taşmaz, odak halkası grafik ekranında da görünür, safe-area ve reduced-motion desteği.',
  v74p0: 'Sessiz varsayılan yok: geçersiz timeframe/universe/preset açık hata döner. Çizimde piksel doğrulaması (ekran dışı Canvas2D), level için sağ eksende fiyat etiketi, bölgelerde %22 dolgu + ince kenar, rozet metni WCAG AA kontrastıyla çizilir.',
  v74p1: 'drawn/drawnNow ile canvasObjects ayrı sayaçlar; span (viewport/visible/candles) ve labelAnchor (axis/inside/auto) sıkı doğrulanır, dejenere geometri reddedilir; senaryo kutusu etiketleri çakışmadan yerleşir; capture metası viewport + ageThresholdMs taşır; tarama şeffaflığı (presetConfig, scoreBreakdown, tieGroup).',
  p0: 'TEK MOTOR: görünür ikinci çizim katmanı kaldırıldı; her öğe tek Vela nesnesi + kendi native etiketi (1 öğe = 1 geometri + 1 etiket, drawn == items.length).',
  p1: 'tradePlan (uzun/kısa örnek senaryo + noPattern), zoneSet deterministik zoneId, kapalı BIST seansında stale:false + ageMs.',
  p2: 'Sıkı doğrulama: labelPosition yalnız start|mid|end, bar indeksi gerçek aralıkla, zone gerçek fiyatlar; zaman dilimi 15m/1h/4h kısa yazımları; get_phone_status canlı tf döner.',
  p3: 'Ayrı version, workerVersion, appVersion, build, schemaVersion, releaseNotes gözlemlenebilirliği.',
  audit: 'open_asset TF bar bekleme, DrawCursor.clear() animasyon iptali, barSpanMs hafta sonu düzeltmesi, PhoneRelay RTT/saat sapması.',
};
