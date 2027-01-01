## Borsam 7.9.1 (build 23 · şema 2026-12-26.v7)

Denetim ve onarım sürümü: çizim/uygulama state kaydı sürekliliği, veri dürüstlüğü (boş seri artık hata), bütçe kayan pencere, alarm kuralları tek kaynakta, depolama hataları görünür.

### Değişiklikler
- A3 · ÇİZİM KAYDI: keep() bekçilere takıldığında (transaction derinliği, sembol/TF geçiş penceresi) çizim olayı sessizce düşüyordu ve hiç yeniden denenmiyordu — kullanıcı çizimi ekranda görür, kayıtta yoktur. Yeni borsam/src/autosave.js: yazılamayan kayıt kirli kalır, 500 ms debounce / 3 sn maxWait / 15 sn interval ile yeniden denenir; visibilitychange(hidden) + pagehide + blur anında yazar; transaction commit settle() ile çift yazma engellenir. Grafik araç çubuğunda #save-state kayıt rozeti (aria-live, reduced-motion).
- A1 · DEPOLAMA: ui-helpers.save() her hatayı yutuyordu; WebView kotası dolunca çizimler sessizce kayboluyordu. save() artık {ok, reason} döner (quota | serialize | unavailable), hata sınıflandırılır ve tek seferde kullanıcıya bildirilir; sayaç ajan teşhisine yazılır. A2: bozuk/uyumsuz kayıtlar dizi beklenen yollarda TypeError üretmiyor (loadList).
- W11/W12 · VERİ DÜRÜSTLÜĞÜ: Bozuk veya boş seri ok:true + barsAvailable:0 ile "başarılı analiz" olarak dönüyordu; ajan veri yokluğunu piyasa gerçeği gibi sunabiliyordu. Analiz araçları ve get_candles artık data_unavailable (retryable) verir; açık from/to penceresinin boş dönmesi meşru sonuç olarak korunur. Enjekte FETCH_FN artık Response ve çözümlenmiş JSON biçimlerini kabul eder, non-ok durum ve chart.error yutulmaz (stub'lı testler gerçekten veri yolunu çalıştırır).
- W1-W7 · PROTOKOL SERTLİĞİ: dakikalık bütçe kayan pencereye çevrildi (sabit pencerede sınır etrafında 2x harcama ölçüldü); defter zaman-dilimi anahtarı paylaşılı normalizeTimeframe ile birebir; iddia sınıfları genişledi (dataset / mutation_record / series, tanımsız araç fail-closed unclassified); prompts/get argümanı katalog + uzunluk doğrulamasından geçiyor (-32602); JSON-RPC batch tavanı 16; dedupe önbelleğine 220 KB zarf tavanı + 5 dk TTL; /api/tv/* uçları bütçe + döngü + denetim izine bağlandı; ETag karakter seti; 500 yanıtları iç mesaj sızdırmıyor.
- W8/W9 · ALARM VE RELAY: Alarm koşul/kayıt kuralları shared/alert-contract.js (2027-01-01.a1) tek kaynağına taşındı — uygulama ve bulut taraması aynı değerlendiriciyi kullanıyor, tanınmayan koşul tetiklenmiyor ve yedekten silinmiyor (invalid olarak raporlanıyor). Relay: attachment'ı okunamayan soket kapanınca sahipliği bilinen komutler iptal edilmiyor (sahte 504 yok).
- TEST: kök npm test → 172 pass / 0 fail; uygulama npm test → 354 koşu / 352 pass / 2 canvas skip; vite build ✓. Yeni kilitler: agent-ledger, protocol-surface, alert-contract, alert-parity, doc-identity, autosave, autosave-wiring, storage-save.
- YAYIN GATE'LERİ (bu sürümde de açık): gerçek cihaz/browser runtime doğrulaması, Pine/AGPL ticari dağıtım kararı ve Vela 0.11.7 yükseltmesi ayrıca ele alınmalıdır; push/bulut alarm vaadi verilmez.

### Yayın paketleri (depo içinde)
- `dagitim/v7.9.1/borsam-v7.9.1-kaynak.zip`
- `dagitim/v7.9.1/borsam-worker-7.9.1.zip`
- `dagitim/v7.9.1/SHA256SUMS.txt`

### Google Drive (aynı sürüm)
- APK: https://drive.google.com/file/d/1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8/view
- Kaynak zip: https://drive.google.com/file/d/1cIazpxjrntxjWqJh44iHnkKdS9KS68kT/view
- Worker zip: https://drive.google.com/file/d/1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2/view
- Klasör: https://drive.google.com/drive/folders/1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR
> Not: APK asset’i bu yayında yok; hazır olduğunda `bash scripts/yayinla.sh --surumle` ile depoya ve Drive’a eklenir.
