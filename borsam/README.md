# Borsam v7.9.3 (Build 25 / versionCode 25)

BIST hisseleri, altın/gümüş ve döviz için grafik + çizim + yapay zekâ + hibrit MCP köprüsü asistanı.

## v7.9.3 (Build 25 / versionCode 25)
- Native açılış/otomatik kayıt zamanlayıcılarının tarayıcı alıcısı düzeltildi.
- Ayarlar, navigasyon, tema, dinamik seçenek ve alarm kontrollerinin gerçek state değişimleri regresyon testleriyle kilitlendi.
- AI fırsat kartı, indikatör ve bulut alarm async hataları toast ile bildirilir; yakalanmamış promise reddi oluşmaz.
Kişisel kullanım için Android uygulaması (Capacitor).

## v7.7.0 (Build 20 / versionCode 20)
- **Veri zinciri:** Worker REST → TradingView → Yahoo → son iyi önbellek; ETag ve tek-uçan-istek birleştirme ile gereksiz ağ trafiği azaltılır.
- **Bulut radar:** `scan_bist` presetleri, zaman dilimi ve filtreler Worker ile aynı eşikleri kullanır; yerel ve bulut önbellekleri ayrı tutulur.
- **Bulut yedek:** İzleme listesi, alarmlar, son varlıklar, görünüm ayarları ve Pine kütüphanesi token/anahtar olmadan Worker'da saklanır; kaçırılmış alarmlar listelenir.
- **MCP köprüsü:** Native foreground-service köprüsü tembel yüklenir; tarayıcı/Node testlerinde native referansı hatasına yol açmaz.

## 01.01.2027 Denetim Turu (uygulama katmanı)

- **A3 · Çizim kayıt sürekliliği (kullanıcı bildirimi):** “çizdiğim grafikler kayboluyor,
  son bıraktığım ancak kapanınca kalıyor” şikâyetinin kökü: `keep()` bekçilere takılınca
  (transaction derinliği, sembol/TF geçiş penceresi) yazım **hiç yapılmıyor ve hiç
  yeniden denenmiyordu**; kapanış/gizlenme flush’ı ve periyodik yazım yoktu. Yeni
  `src/autosave.js` ile: yazılamayan kayıt **kirli** kalır → 500 ms debounce, 3 sn
  maxWait, 15 sn interval ile yeniden deneme; `visibilitychange(hidden)` + `pagehide` +
  `blur` → anında yazma; transaction commit `settle()` (çift yazma yok). Grafik araç
  çubuğunda **kayıt rozeti**: `kaydedildi · 14:32` / `kaydediliyor…` / `kaydedilemedi`
  (`aria-live`, reduced-motion, renk dışı metin ipucu). Test kapısı: 10 + 7 yeni test.


Kök `DENETIM-RAPORU-2027-01-01.md` ile birlikte okunur. Uygulamada bulunan ve kapatılanlar:

- **A1 · Sessiz depolama kaybı (kritik-kullanıcı etkisi):** `ui-helpers.save()` her hatayı
  `catch {}` ile yutuyordu. Capacitor WebView kotası dolduğunda (~10 MB; uzun çizim
  geçmişi, çok varlık) çizimler **kaydedilmeden** sessizce düşüyor, kullanıcı
  "kaydoldu" sanıyordu. Artık `save()` `{ok, reason}` döner (`quota | serialize |
  unavailable`), hata sınıflandırılır (`QuotaExceededError`, `NS_ERROR_DOM_QUOTA_REACHED`,
  code 22/1014) ve `setStorageFailureListener` üzerinden tek seferde (60 sn cooldown)
  **“Kaydedilemedi”** uyarısı + Ayarlar eylemi gösterilir; sayaç `manage_indicators`
  teşhisinde `storage` alanıyla ajana da görünür. Dairesel veri (JSON.stringify hatası)
  de aynı yoldan raporlanır.
- **A2 · Bozuk kayıt çökmesi:** `alerts/recent/pine/agentIndicators/agentPine/drawingTemplates`
  anahtarlarında dizi bekleniyor, bozuk/uyumsuz kayıt (nesne, sayı, yarım JSON)
  TypeError üretiyordu. Yeni `loadList()` biçim doğrulamasıyla boş diziye düşürür.
- **Alarm kuralları tek kaynakta (W8):** `src/alerts.js` artık `shared/alert-contract.js`
  import eder (protokol `2027-01-01.a1`); bulut taraması (`relay-do.js → sweepAlarms`)
  aynı değerlendiriciyi kullanır. Tanınmayan koşul **tetiklenmez ve silinmez**
  (`invalid` olarak raporlanır). Kilit: `test/alert-parity.test.mjs`.
- **Doğrulanan (değişiklik gerekmedi):** asistan onay akışı fail-closed (süresi dolmuş
  proposal `proposal_expired`, yanlış kapsam `scope_mismatch`, eşzamanlı çift onay
  `proposal_inflight`, alt işlem hatası `operation_failed`, 12 eylem tavanı
  `too_many_actions`); `migrateWatch` ve sohbet metni `esc()` ile korunuyor; çizim
  transaction/rollback yolu kapsam ve history olaylarını kontrol ediyor
  (`rollback_scope_unsafe`, `rollback_history_unsafe`, `rollback_untracked_mutation`).
- **Test kapısı:** kök `npm test` → **172 pass / 0 fail** (yeni: `agent-ledger`,
  `protocol-surface`, `alert-contract`, `doc-identity`), uygulama `npm test` →
  **337 koşu / 335 pass / 2 canvas skip**, `vite build` ✓.

## Çizim düzenleme v2 + görsel kimlik (29.12.2026)
- **Seçim artık grafiği kapatmıyor:** Tek dokunuş yalnız nesneyi seçer; seçili nesnenin üzerinde yüzen **işlem çubuğu** (stil · kopyala · kilit · göster/gizle · öne · arkaya · sil) açılır. Stil paneli çift dokunuş / kalem düğmesi ile açılır.
- **Çoklu seçim:** Grafikte `Shift`/`Ctrl` ile eklemeli seçim; seçilen tüm nesneler birlikte taşınır, tek işlemde (`updateMany`) yazılır. Paneldeki seçim listesiyle grafik aynı state’i paylaşır.
- **Mıknatıs:** Sürüklerken çizim en yakın **mum açılış/yüksek/düşük/kapanış** seviyesine ve mevcut çizim seviyelerine oturur; zaman ekseni bar başlangıcına hizalanır. Ekranda kılavuz çizgisi + fiyat etiketi, oturduğunda hafif titreşim. Yerleştirme çubuğundaki **Mıknatıs** düğmesiyle kapanır (tercih `settings.drawingSnap`).
- **Doğru nesne yakalanır:** İsabet testi artık `zIndex` sırasına uyar (önce `docs.reverse()` kullanılıyordu; “Öne getir” sonrası hâlâ alttaki nesne seçiliyordu). Tutamaçlar yalnız seçili nesnede görünür.
- **Klavye:** Ok tuşları seçili çizimi 1 bar / 4 tick kaydırır (`Shift` ×10) ve 420 ms sonra **tek işlemde** yazar (her tuş undo adımı üretmez). `Delete` siler, `Ctrl/⌘+Z` geri alır, `Enter` stili açar, `Esc` seçimi bırakır.
- **Geri alınabilir silme:** Silme sonrası toast’ta **Geri al** düğmesi çıkar. Kilitli nesne silinemez/taşınamaz ve nedeni söylenir.
- **Nesne ağacı:** Her satırda renk şeridi + araç ikonu + Türkçe araç adı; gruplar başlık olarak listelenir (gizle/göster, yeniden adlandır, grubu çöz); satır başına kopyala; panelde **“Uygula (n)”** sayacı ve kaydedilmemiş değişiklikle kapatmaya çalışınca uyarı (draft sessizce atılmaz).
- **Görsel kimlik:** Mor-indigo “AI” paleti kaldırıldı. Yeni sistem: sıcak mürekkep grileri + **altın** marka (`--accent`), **çelik mavisi** asistan/bilgi rengi (`--ai`, `--ai-2`, `--ai-line`), matlaştırılmış yeşil/kırmızı, açık temada sıcak kâğıt zemini (`#f4f2ee`). Birincil düğmeler 135° mor gradient yerine altın `--btn-primary` kullanır; odak halkası marka altını; gölgeler katmanlı ve yumuşak; tipografi tek `--font-ui` yığınında. Tüm metin çiftleri WCAG AA korunuyor.
- **Test kapısı:** `npm test` → **311 test (309 pass + 2 canvas skip)**. Yeni `test/drawing-edit.test.mjs` (saf düzenleme mantığı) + `ux-visual` içinde çizim/HUD/palet sözleşmeleri.
- **Genel görsel kontrol (29.12.2026):** Kalan mor kalıntılar (AI orb/düğme gölgeleri, “kaldığın yerden devam” kartı) temizlendi; koyu temada `--down` AA’ya çekildi (`#e76b7d`), açık tema CTA gradyanı beyaz metinle AA (`#8a641d→#6d4f11`); grafik analiz renkleri (destek/direnç, OB, FVG, trend, fib) neon tondan mat tonlara alındı. Dokunmatikte hedefler 40px (ana eylem 44px), grafik araç çubuğu 38px yüksekliğe çıktı, 10px altı etiket kalmadı, ölü `#dock z-index:45` silindi, seçim çubuğu 360px ekranda taşmıyor (sohbet panelinin de altında kalıyor).

## Tam kontrol + APK (29.12.2026 · v7.9.0 / build 22)
- **Ajan kendi kendine yönetir:** `open_asset` ve `set_viewport` artık **gezinme** komutudur — varlık ve zaman dilimini ajan onay kartı beklemeden değiştirir (tüm profillerde). `readonly` profilinde grafiğe dokunmaz.
- **Tam Kontrol (full) profili:** çizim, serbest çizim, silme, geri alma, indikatör, replay, Pine, alarm ve takip listesi komutları **onay beklemeden** uygulanır. `chart_alert` profilinde bunlar onay kartına düşmeye devam eder; bilinmeyen metot her profilde reddedilir (fail-closed korunur).
- **Politika tek yerde:** `shared/approval-contract.js` → `requiresApproval({permission, method, params})`. Köprü (`src/mcp-bridge.js`) yalnız bunu çağırır; ajan kılavuzu (`src/guide.js`) da yeni davranışı anlatır.
- **Ayarlar → MCP Köprüsü:** izin profillerinin ne yaptığı seçili profilin altında tek satırda yazılı.
- **Order block denetimi:** `test/order-blocks.test.mjs` — yükseliş/düşüş kırılımında son ters mumun bant olarak bulunması, bölge altına kapanışta geçersizleşme ve OB/FVG renklerinin ayrışması.
- **APK:** `bash scripts/yayinla.sh` paketi + `python3 borsam/tools/apk_imzala.py --surum 22 --taban <build21>.apk`. İmza kimliği `DC:FA:74:86:…:8C:D7` (build 18'den beri aynı).

## Görsel & deneyim paketi (27.12.2026)
- **Açılış hızı:** Grafik motoru (`@luxalgo/vela` + Pine yorumlayıcısı) statik import edilmiyor; `loadVela()` ile yalnız grafik/palet ilk istendiğinde yükleniyor. Açılış paketi **4.33 MB → 0.45 MB** (gzip **1.19 MB → 0.15 MB**). Ana ekran, Piyasalar ve AI sekmeleri motordan bağımsız açılır.
- **Grafik iskeleti:** Motor yüklenirken `#chart` boş kalmıyor; ızgara dokusu + "Grafik hazırlanıyor… / Grafik çiziliyor…" durumu ve yumuşak kapanış gösteriliyor (15 sn'lik `ready()` yarışı artık sessiz değil).
- **Çizim paleti:** 79 aracın her biri kendi ikonunu taşır (`toolIconPath`, grup yedeğiyle); ikon yoksa grubunun simgesi kullanılır. Palet artık metin okumadan taranabilir.
- **Tema sistemi:** `--border`, `--gold` ve `--r-xs/sm/md/lg` tanımlandı (önceden `var(--border, rgba(255,255,255,…))` beyaz-saydam değere düşüyordu; açık temada onay kartı/Ajan Konsolu çerçevesiz görünüyordu). Açık tema altın vurgusu AA'ya çekildi; tema değişiminde kabuk yüzeyleri yumuşak geçiş yapıyor; sistem teması değişimi dinleniyor.
- **Veri görselleştirme:** Sparkline'lar gradyan alan dolgusuyla çizilir; teknik skor halkası hedefe doğru animasyonla çizilir ve sayı sayarak gelir (`prefers-reduced-motion`'da ikisi de kapalı).
- **Bildirim disiplini:** Toast'lar sıralı kuyruğa alındı (aynı anda gelen "Hızlı hareket" bildirimleri birbirini silmiyor, kuyruk sayacı görünür). Alarm tetiklendiğinde üstte 15 sn kalabilen uyarı bandı + titreşim gösterilir; **"Test et"** artık uyarıyı gerçekten gösterir ve arka plan bildirimi için bulut yedeği gerektiğini söyler.
- **Veri/pil kontrolü:** Ayarlar → Görünüm → **"Açılışta tarama"**. Kapalıyken açılışta BIST 30 taraması başlamaz (mobil veri/pil harcanmaz).
- **Sağlamlık:** Ana ekran nabız kartları ve "Son Grafik" kartı her 60 sn'de DOM'u yeniden kurmuyor (odak ve yatay kaydırma korunur); fiyat gelmediğinde başlıkta eski değer "canlı" gibi kalmıyor (`–` gösterilir); canlı fiyat `tabular-nums` ile titremiyor.
- **Test kapısı:** `npm test` → **311 test (309 pass + 2 canvas skip)**. Yeni: `test/ux-visual.test.mjs` (statik görsel sözleşmeler) + `test/app-smoke.test.mjs` (`happy-dom` ile gerçek DOM açılış smoke testi). Test komutu `node --test --test-force-exit` (uygulama zamanlayıcıları test sürecini asılı bırakmasın).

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
