## Borsam 7.9.0 (build 22 · şema 2026-12-26.v7)

Tam kontrol: ajan hisse/zaman dilimi/görünümü kendisi değiştirir; Tam Kontrol profilinde onay kartı yok. Görsel kontrol düzeltmeleri.

### Değişiklikler
- ONAY POLİTİKASI: open_asset ve set_viewport artık gezinme (navigation) komutudur — kayıtlı veriye dokunmaz, hiçbir izin profilinde onay kartı açmaz. Ajan tek çağrıda varlık + zaman dilimi değiştirip devam eder.
- TAM KONTROL: full profilinde draw_layer/draw_custom_sketch/delete_drawings/clear_drawings/undo_drawing/manage_indicators/manage_replay/run_pine/manage_alerts/toggle_watchlist onay beklemeden uygulanır. readonly ve chart_alert profillerinde mutasyonlar approval_required döndürmeye devam eder (fail-closed davranış ve bilinmeyen metot reddi korunur).
- UYGULAMA İÇİ ASİSTAN: symbol/asset/timeframe/viewport eylemleri gezinme sayılır ve onay kartı açmadan uygulanır; çizim/silme/indikatör eylemleri onay ister.
- GÖRSEL KONTROL: koyu temada --down 4.42 → 5.24 (AA), açık tema CTA gradyanı 4.25 → 5.36/7.56; mor gölge kalıntıları tokenlara bağlandı; grafik analiz paleti (destek/direnç, OB, FVG, trend, fib) mat tonlara çekildi; dokunmatik hedefler 40/44 px; 10.5 px yazı tabanı; ölü #dock z-index kaldırıldı; seçim çubuğu 360 px ekranda taşmıyor ve sohbet panelinin altında kalıyor.

### Yayın paketleri (depo içinde)
- `dagitim/v7.9.0/borsam-v7.9.0-kaynak.zip`
- `dagitim/v7.9.0/borsam-worker-7.9.0.zip`
- `dagitim/v7.9.0/SHA256SUMS.txt`

### Google Drive (aynı sürüm)
- APK: https://drive.google.com/file/d/1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8/view
- Kaynak zip: https://drive.google.com/file/d/1cIazpxjrntxjWqJh44iHnkKdS9KS68kT/view
- Worker zip: https://drive.google.com/file/d/1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2/view
- Klasör: https://drive.google.com/drive/folders/1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR- `dagitim/v7.9.0/borsam-v22.apk`
