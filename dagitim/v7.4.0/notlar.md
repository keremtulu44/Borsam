## Borsam 7.4.0 (build 12 · şema 2026-12-25.v4)

Sertleştirme: sessiz varsayılana düşme bitti (timeframe/universe/preset), çizim doğrulaması piksel tabanlı, sayaçlar ve etiketler yeniden tanımlandı, tarama şeffaflaştı.

### Değişiklikler
- P0 BOR-01: Geçersiz timeframe ok:false + reason:invalid_enum + code:invalid_timeframe + allowed listesi döner; 15m/1h/4h/1d/15dk/1sa kısa yazımları kanonik değere normalize edilir, yanıtta timeframe + timeframeRequested.
- P0 BOR-02: Geçersiz universe sessizce bist30a düşmez; allowed:["bist30","bist50"] ile açık hata döner.
- P0 BOR-03/BOR-31: preset ve filtreler sıkı doğrulanır; taşan değerler filter_out_of_range uyarısıyla kelepçelenir ve uygulanan değer filtersApplied içinde görünür.
- P1 BOR-05: lastBarClosedAt artık gelecekte değil; günlük BIST barı 18:10 TR seans kapanışıyla kapanır (time+24s yok). Kestirim barCloseEstimated, gelecek kapanış barCloseInFuture + live_bar_close_in_future uyarısıyla işaretlenir.
- P1 BOR-04/BOR-06/BOR-38: Çizim doğrulaması gerçek piksel üzerinden (ekran dışı Canvas2D) yapılır; level çizgisi tam genişlik + sağ eksende fiyat pilli, bölgeler %22 dolgu + üst/alt ince çizgi ile çizilir. Rozet zemini %92 opak, metin rengi WCAG AA kontrastına göre otomatik seçilir.
- P1 BOR-07: drawn ve drawnNow (bu çağrıda çizilen) ile canvasObjects (tuvalde duran toplam nesne) ayrı sayaçlardır; draw_layer ve draw_custom_sketch yanıtlarında birlikte döner.
- P1 BOR-08/BOR-41: span alanı viewport|visible|candles|bar sayısı olarak doğrulanır (geçersizse invalid_span); aynı bar ve fiyata düşen noktalar degenerate_geometry ile sessizce çizildi sayılmaz.
- P1 BOR-09: labelAnchor yalnız axis|inside|auto (geçersizse invalid_label_anchor + allowed); etiketler 40 karakterle sınırlıdır.
- P1 BOR-10/BOR-40: maxLines 1..3 aralığına kelepçelenir; note için label zorunludur ve boş etiket anlamsız Not yazısı üretmez.
- P1 BOR-24: çizim ve kare yanıtlarında barIndexBase:phone, barsAvailableMeaning, firstBarTime/lastBarTime döner; bulut serisi barIndexBase:cloud ile ayrılır.
- P1 BOR-26: capture_chart_image metası viewport {firstBarTime,lastBarTime,firstBarIndex,lastBarIndex,barsVisible,minPrice,maxPrice,barIndexBase} ve ageThresholdMs taşır; pan/zoom kayması ölçülebilir.
- P1 BOR-37: senaryo kutusunda hedef/giriş/stop etiketleri sol hizalı ve dikey kaydırmalı yerleştirilir; kâr/zarar bölgeleri TradingView tarzında doldurulur.
- P1 BOR-27/BOR-28/BOR-29/BOR-30/BOR-35: tarama presetleri gerçek filtre olarak çalışır (gainers/losers), presetConfig eşikleri yanıtta açıktır, skor modeli scoreBreakdown{baseline,parts,penalty,cap,raw}+capReason ile şeffaflaşır, eşit skorlar tieGroup ile döner, scan_bist timeframe alır.
- P1 BOR-32/BOR-33: islemSenaryosu yon + invalidation + riskOdulHedef alanlarını taşır; bölge genişliği ≤1,2×ATR ile sınırlanır, aşarsa lowConfidenceZone + originalLow/originalHigh döner.
- P2 BOR-13/BOR-14/BOR-15/BOR-16/BOR-18/BOR-19/BOR-20/BOR-22/BOR-25/BOR-34: barsAvailable anlamları (seriesLength/returned/loadedBars) ayrıldı, zoneId zaman dilimi öneki taşır, tek scoringProfile kimliği (full-v2 + legacyProfile), barTimestampConvention, price SAYI kalır + priceInfo{live,lastClosedBar}, trend bandı minimum eşiği, seans/dilim duyarlı staleReason, matched+returned sayıları.
- P2 BOR-12/BOR-23: llms.txt/llms-full.txt her çizim türü için çalışan örnek, tarama satır şeması, barsAvailable anlam sözlüğü, skor modeli + cap, preset eşikleri ve zaman tabanlı koordinat tavsiyesi ile güncellendi.
- P2 DRAW-01: çizim araçları @napi-rs/canvas ile GERÇEK tuvale çizilip piksel/kontrast ölçümüyle doğrulanır (her tür için PNG artefaktı üretilir).

### Yayın paketleri (depo içinde)
- `dagitim/v7.4.0/borsam-v7.4.0-kaynak.zip`
- `dagitim/v7.4.0/borsam-worker-7.4.0.zip`
- `dagitim/v7.4.0/SHA256SUMS.txt`

### Google Drive (aynı sürüm)
- APK: https://drive.google.com/file/d/1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8/view
- Kaynak zip: https://drive.google.com/file/d/1cIazpxjrntxjWqJh44iHnkKdS9KS68kT/view
- Worker zip: https://drive.google.com/file/d/1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2/view
- Klasör: https://drive.google.com/drive/folders/1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR
> Not: APK asset’i bu yayında yok; hazır olduğunda `bash scripts/yayinla.sh --surumle` ile depoya ve Drive’a eklenir.
