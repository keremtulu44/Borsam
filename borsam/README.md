# Borsam v7.7.0 (Build 19 / versionCode 19)

BIST hisseleri, altın/gümüş ve döviz için grafik + çizim + yapay zekâ + hibrit MCP köprüsü asistanı.
Kişisel kullanım için Android uygulaması (Capacitor).

## v7.7.0 (Build 19 / versionCode 19)
- **Veri zinciri:** Worker REST → TradingView → Yahoo → son iyi önbellek; ETag ve tek-uçan-istek birleştirme ile gereksiz ağ trafiği azaltılır.
- **Bulut radar:** `scan_bist` presetleri, zaman dilimi ve filtreler Worker ile aynı eşikleri kullanır; yerel ve bulut önbellekleri ayrı tutulur.
- **Bulut yedek:** İzleme listesi, alarmlar, son varlıklar, görünüm ayarları ve Pine kütüphanesi token/anahtar olmadan Worker'da saklanır; kaçırılmış alarmlar listelenir.
- **MCP köprüsü:** Native foreground-service köprüsü tembel yüklenir; tarayıcı/Node testlerinde native referansı hatasına yol açmaz.

## v7.3.0 (APK 11.0 / versionCode 11) — geçmiş sürüm
- **P0 1 öğe = 1 nesne:** Görünür ikinci çizim katmanı (`#borsam-vector-canvas`) kaldırıldı; doğrulama ekran dışı tuvalde. Her öğe tek Vela nesnesi + kendi native etiketi (`place`/`side`), `drawn == items.length`.
- **P0 zone:** `time` tabanlı bölge verilen iki gerçek fiyatı kullanır (`low`/`high` desteği); ±ATR genişletme yalnız tek fiyatta.
- **P0 bar:** Ham bar indeksi, negatif `barsBack`, `out_of_range` + `validRange` raporu; doğrulama telefonun `barsAvailable` değerine göre.
- **P1 yaşam döngüsü:** `draw_custom_sketch` varsayılan `append:true`; `list_drawings`, `delete_drawings(ids)`, `undo_drawing`; `clear_drawings(ids)` seçmeli.
- **P1 ok sözleşmesi:** `ok = (rendered > 0)`, `verified` ayrı; `{ok:false, drawn:8}` çelişkisi bitti; anlamsız "Not" etiketleri kaldırıldı; destek bantları tek kutuda birleşir.
- **P2:** `labelPosition` yalnız `start|mid|end` (aksi halde `allowed` ile hata) ve `place` ile gerçek görsel etki; `get_phone_status.timeframe` canlı grafikten; zaman dilimi `15m/1h/4h/1d` kısa yazımları; `get_scorecard.total`/`components` dolu.

## v7.2.0 (APK 10.0 / versionCode 10)
- **P0:** `pointToScreen` (`bar→x`, `price→y`) + `computeScreenGeometry` ekran koordinatlı vektörel çizim katmanı (`arrow`, `line`, `channel`, `fib`, `scenario`, `path`, `note`, `zIndex: 10000`) + aynı karede piksel/nesne doğrulaması (`verified: true|false`).
- **P1:** `tradePlan` (uzun/kısa örnek plan + `noPattern: true`), `zoneSet` deterministik `zoneId`, kapalı BIST seansında doğru `stale: false` + `ageMs`.
- **P2–P3:** Aktif timeframe `barsAvailable`, eksik kanal `needs_from_to_through`, `version` / `appVersion` / `build` / `schemaVersion` metadata.
- **Denetim:** `gradle.properties` ve `gradle-wrapper.properties` geri yüklendi, `open_asset` TF bar bekleme, `DrawCursor.clear()` animasyon iptali, hafta sonu `barSpanMs` düzeltmesi, `e.message` hata koruması.

## v3'te neler var
- **Piyasa şeridi:** BIST 100 · Dolar/TL · Gram Altın · Ons Altın · Ons Gümüş · Euro/TL canlı kartları (dokununca grafiği açar).
- **Ana menü:** piyasa özeti kartı, hızlı işlemler (Piyasayı özetle · Teknik skor · Çoklu zaman dilimi · AI ile özel çiz · Günün tablosu · İndikatörler), son açılanlar, sparkline'lı takip listesi, alarm zili her satırda.
- **Günün tablosu:** takip listesindeki varlıklardan 1G/1A performans + teknik skor tablosu.
- **Fiyat alarmları:** varlık başına ≥/≤ seviyesi; tetiklenince tek seferlik bildirim (ülke içi yerel, sunucusuz).
- **İndikatör paneli:** Trend / Osilatörler / Hacim / Volatilite grupları, aç-kapat işaretleri, EMA20/SMA50/EMA200 hızlı tuşları, "yapay zekâya indikatör yazdır" satırı.
- **Teknik skor kartı (0-100):** trend, momentum, konum, hacim/oynaklık bileşenleriyle yerel hesap; AI bağlamına da gider.
- **Çoklu zaman dilimi özeti:** saatlik → haftalık yapı/RSI/MACD uyumu.
- **Komutlar:** `altın aç`, `ons altın günlük`, `gümüşe destek çiz`, `dolar`, `piyasayı özetle`, `teknik skorumu göster`, `çoklu zaman dilimini özetle`, `altın ve gümüşü karşılaştır`…
- **Görsel soru (vision):** grafik fotoğrafı/görsel ekleyip modele inceletebilirsin (`vision` görevi, görsel 3 MB altına küçültülür).
- **Yedek davranış:** AI cevap veremezse uygulama çökmez; aynı bağlamdan yerel teknik özet (skor, destek/direnç, RSI, MACD, Bollinger) gösterilir.

## Klasörler
| Yol | İçerik |
|---|---|
| `src/main.js` | Ekran, ana menü, şerit, sohbet, alarmlar ve komutların çalıştırılması |
| `src/lib/assets.js` | Varlık kataloğu: BIST + `EMTIA:*` + `FX:*`, takma adlar ("altın", "dolar"…) |
| `src/yahoo.js` | Çok piyasalı sağlayıcı (BIST dilimleri, GC=F/SI=F, USDTRY=X); gram altın sentezi |
| `src/ai.js` | **`/v1/chat/completions` istemcisi** (`/v1/ask` yedek), önbellek, eşzamanlılık sınırı, hata tablosu |
| `src/analysis.js` | Seviye, trend, formasyon, EMA/MACD/Bollinger, pivot-noktaları (P1…), performans |
| `src/scorecard.js` | 0-100 teknik skor kartı |
| `src/indicators.js` | İndikatör grupları + hızlı MA seçimleri |
| `src/draw.js` | Hazır çizim araçları ve yapay zekânın hisseye özel çizimi (`sketch`) |
| `src/commands.js` | Yapay zekâsız anlaşılan Türkçe komutlar |
| `src/alerts.js` | Yerel fiyat alarmı kuralları |
| `src/net.js`, `src/keyboard.js` | Ağ katmanı (Capacitor köprüsü/önizleme), çizim klavye davranışı |
| `src/symbols.json` | BIST hisse ve endeks listesi |
| `server.mjs` | Yalnızca önizleme: `www` sunumu + Yahoo vekili + `/ai` AI vekili (env anahtar) |
| `test/` | Birim + canlı testler (`npm test`, gerçek veriyle `CANLI=1 npm test`) |
| `ARASTIRMA.md` | Rakip araştırması ve v3'e yansımaları |

## Kullanım
- `npm ci`, ardından `npm run build && npm run dev`: tarayıcı önizlemesi (http://localhost:8080).
- `SURUM=3 ./apk-yap.sh`: `apk/borsam.apk` üretir. Her sürümde sayıyı artır. Node 24+, JDK 21, Android SDK 37 + `imza/` gerekir.
- Testler: `npm test`; canlı Yahoo doğrulaması: `CANLI=1 npm test`.

## Gram altın nasıl hesaplanır?
Gram altın sembolü Yahoo'da doğrudan yoktur. Uygulama **Ons Altın (GC=F, USD/ons) × USD/TRY ÷ 31,1034768**
ile mum mum çarparak gram (TL/gr) serisi üretir. Ons Gümüş = `SI=F`, Dolar = `USDTRY=X`, Euro = `EURTRY=X`.

## AI bağlantısı (sözleşme özeti)
- Ana yol `POST /v1/chat/completions`; `Authorization: Bearer <API anahtarı>`; model görev adı (`fleet/fast/deep/code/web/vision`), varsayılan `auto`. `/v1/ask` yedek sözleşmedir.
- Uzun aradan sonra önce `GET /healthz` (en çok 120 sn uyandırma), sonra soru. SSE: `wait` bekletir, başarı yalnız `done` satırıdır; `problem` cevap alınamadığı anlamına gelir ve tekrar denenmez.
- Sessizlik sınırı 45 sn, toplam sınır 200 sn. Hata tablosu: 400/422 ve 401 tekrar yok; 404 `model_not_found` ise bir kez `fleet`; 413 metni kısalt; 429+`Retry-After` bir kez bekle; 429 `ask_daily_limit_reached` UTC gece yarısına kadar bekle; 502/503/504 `problem` gibi.
- Aynı anda en çok 2 AI isteği; aynı sorunun cevabı önbellekte (10 dk). İstemci hızlı tekrar döngüsü kurmaz.
- `/v1/ask` yalnızca yedek yoldur; ana bağlantıda chat completions sözleşmesi kullanılır. Anahtar Ayarlar ekranından girilir.
- Telefonda adres+anahtar **Ayarlar** ekranından girilir, koda/loga/Git'e yazılmaz. Önizlemede `server.mjs` vekili `AI_BASE_URL`/`AI_API_KEY` ortam değişkenleriyle çalışır (`.env.example`).
- Sohbet geçmişi sunucuda tutulmaz; uygulama son mesajları her seferinde `messages` ile gönderir. Görselde `image_url` (base64 data URL, <3 MB) kullanılır.
