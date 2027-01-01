# Borsam v7.9.3 / Build 25 Hibrit MCP Sunucusu (Cloudflare Workers + SQLite Durable Object)

Bu klasör, **Borsam v7.9.3** (build 25, şema `2026-12-26.v7`) için **7/24 çalışan bulut MCP sunucusu + telefon WebSocket köprüsüdür**. Sürümün ana hedefi: **güçlü bir ajana güvenli, öngörülebilir ve manipülasyonsuz bir araç yüzeyi** vermek (ajan sözleşmesi + bütçe/tekrar/döngü korumaları) ve **Ajan Konsolu** ile telefonda şeffaf denetim.

> **Dağıtım kuralı (yeni sistem):** Her sürümün çıktısı **iki yerde birden** durur — **GitHub Releases** (APK + kaynak zip + worker zip, sha256 listesiyle) ve **Google Drive** (aynı dosyalar). Drive tek başına yeterli sayılmaz; GitHub'da sürüm etiketi + asset yoksa sürüm "yayınlanmış" kabul edilmez.

## 01.01.2027 · v7.9.3 / build 25 — buton ve açılış kararlılığı

- Native açılış ve otomatik kayıt zamanlayıcıları doğru tarayıcı alıcısıyla çağrılır; Chromium `Illegal invocation` hatası giderilir.
- Ayarlar, navigasyon, tema, dinamik seçenek ve alarm kontrollerinin gerçek tıklamayla state değiştirdiği regresyon testleriyle kilitlenir.
- AI fırsat kartı, indikatör ve bulut alarm async hataları toast ile kullanıcıya bildirilir; yakalanmamış promise reddi oluşmaz.

## 01.01.2027 Denetim Turu → v7.9.1 / build 23 olarak yayınlandı

Kod + protokol + doküman denetimi. Ayrıntı ve ölçümler: **`DENETIM-RAPORU-2027-01-01.md`**.

- **W1 bütçe:** Dakikalık bütçe gerçekten **kayan pencere**ye çevrildi. Sabit pencerede sınırın iki tarafında tam limit yeniden harcanabiliyordu (ölçülen: 61 sn'de 360 birim = 2× limit); artık kapanan dakikanın sarkan payı devralınır ve `meta.budget.carriedUsed` ile görünür.
- **W2 zaman dilimi:** Defter anahtarı (`timeframeKey`) paylaşılı `normalizeTimeframe`'e bağlandı. Eski kopya `1h → 1` üretip **1 dakikalık dilimle çarpışıyordu** — S6 TF izolasyonu, `analysis_seen`/`drawsByTf`/`frameSeen` kayıtları yanlış anahtara yazılıyordu.
- **W3 iddia sınıfları:** 40 araçtan 19'u generic `meta` sınıfına düşüyordu (`scan_bist` "skor diyemem" diyor ama skor dönüyordu). Yeni sınıflar: `dataset` (tarama → universe+timeframe+scannedAt atfı), `mutation_record` (çizim silme/gezinme/alarm/takip), `series` (Pine çıktısı); tanımsız araç **fail-closed `unclassified`** döner ve `test/agent-ledger.test.mjs` her aracı beyaz listede tutar.
- **W4 prompt enjeksiyonu:** `prompts/get` argümanı doğrulanmıyordu — 27 KB rastgele metin ve enjekte ifade ajanın talimat kanalına aynen geçiyordu. Artık yalnız katalogdaki kısa sembol kodları kabul edilir (-32602).
- **W5 batch:** Tek JSON-RPC batch isteği 16 unsurla sınırlı (`MCP_MAX_BATCH` ile yükseltilebilir); önceden sınırsızdı.
- **W6 REST:** `/api/tv/*` uçları bütçe + döngü + denetim izine bağlandı (429 + `budget_exceeded`); `/api/analyze` ortak `restTool` zarfına geçti; ETag başlığı karakter setine kavuştu; 500 yanıtları iç hata metnini sızdırmıyor; 401/403/404/405/413 zarfları `ok:false` + `code` taşıyor.
- **W7 önbellek:** Dedupe önbelleğine bayt tavanı (220 KB/zarf) + 5 dk TTL geldi; devasa zarflar önbelleğe alınmaz ve `get_session_digest → cache` ile `suggestions` içinde raporlanır.
- **W8 alarm kuralları:** Yeni `shared/alert-contract.js` (protokol `2027-01-01.a1`) — uygulama (`borsam/src/alerts.js`) ve Worker (`relay-do.js → sweepAlarms`) aynı değerlendiriciyi kullanır. Eski Worker heuristiği (`above` olmayan = `below`) yedeğe karışan bir koşulu ters yönde tetikleyip kullanıcı alarmını silebiliyordu; kota çekmeleri 4'lü havuza alındı.
- **W9 relay:** Attachment'ı okunamayan bir soket kapanınca sahipliği **bilinen** bekleyen komutlar iptal edilmiyor (sahte "bağlantı kapandı" → 504 yerine komut sahibi sokette bekliyor).
- **W10:** Bozuk percent-kodlama (`/api/candles/%E0%A4%A`) `URIError` ile 500 üretmiyor.
- **A3 çizim kaydı:** `keep()` bekçiye takılınca çizim olayı sessizce düşüyordu ve yeniden denenmiyordu; kapanışta/gizlenirken yazan akış yoktu. Yeni `borsam/src/autosave.js` kirli kaydı 500 ms/3 sn/15 sn ile yeniden dener, `pagehide`/`visibilitychange` anında yazar, araç çubuğunda **kayıt rozeti** gösterir.
- **Doküman senkronu:** README/borsam README başlıkları `v7.9.0 / build 22`, `SURUM-DAGITIMI.md` kimlik tablosu, `AJAN-PROMPTU*.md` "40 araç" + sözleşme `2026-12-27.1`. Bu eşleşme `test/doc-identity.test.mjs` ile kilitli — sürüm yükseltirken doküman unutulursa test kırılır.
- **Doğrulanıp dokunulmayanlar:** Sohbet metni `esc()` ile kaçırılıyor (innerHTML XSS yok), `eval`/`new Function` yok, uzak sunucuda WSS zorunlu, token yedeği iki katmanda da reddediliyor, imzalama kimliği kalıcı.
- **Test kapısı:** kök `npm test` → **172 pass / 0 fail**, uygulama `npm test` → **354 koşu / 352 pass / 2 skip (canvas)**.
- **Çizim kaydı (A3):** yazılamayan kayıt artık kirli sayılıp yeniden denenir (500 ms / 3 sn / 15 sn) ve sayfa gizlenirken/kapanırken anında yazılır; araç çubuğunda **kayıt rozeti** var. Yeni: `test/agent-ledger`, `test/protocol-surface`, `test/alert-contract`, `test/doc-identity`, `borsam/test/autosave`, `borsam/test/autosave-wiring`, `borsam/test/alert-parity`, `borsam/test/storage-save`.

## 27.12.2026 v7.7.0 Sürümü

- **Veri zinciri:** Uygulama mum/kota isteklerinde Worker REST → TradingView beslemesi → Yahoo → son iyi önbellek sırasını kullanır; ETag ile değişmeyen seriler 304 döner.
- **Analiz ve tarama:** `get_full_analysis`, skor kartı, destek/direnç ve `scan_bist` ortak 220 barlık temiz seri ve `full-v2` skor profilini kullanır. Tarama zaman dilimi, preset eşikleri ve filtre sınırları yanıtta açıklanır.
- **Kullanıcı durumu ve alarmlar:** İzleme listesi, alarmlar, son varlıklar, görünüm ayarları ve Pine kütüphanesi token/anahtar içermeden Worker Durable Object'te yedeklenir; kaçırılmış alarm olayları ayrı uçtan okunabilir.
- **Sürüm kimliği:** Worker ve uygulama `7.7.0`, build `20`, şema `2026-12-26.v7`; kök ve uygulama `package-lock.json` dosyaları da aynı sürümü taşır.
- **Görsel & deneyim paketi (27.12.2026):** Grafik motoru artık gerçekten tembel yükleniyor — açılış JS paketi **4.33 MB → 0.45 MB** (gzip 1.19 MB → 0.15 MB); Vela + Pine tek seferde yalnız grafik ilk açıldığında geliyor. Grafik açılırken boş siyah alan yerine iskelet + durum metni gösteriliyor. Çizim paletindeki 79 aracın artık kendi/grubunun ikonu var (önceden hepsi aynı çizgi ikonuydu). Tema token'ları düzeltildi (`--border`, `--gold`, `--r-*`), açık tema altın vurgusu WCAG AA'ya çekildi, canlı fiyat rakamları `tabular-nums` ile titremiyor. Ana ekran nabız kartları 60 sn'lik yenilemede DOM'u yeniden kurmuyor (odak/kaydırma korunuyor), sparkline'larda gradyan alan dolgusu ve skor halkasında çizim animasyonu var, bildirimler sıralı toast kuyruğuna alındı, alarm tetiklendiğinde üstte kalıcı uyarı bandı + titreşim gösteriliyor. Ayarlar → Görünüm'e **"Açılışta tarama"** anahtarı eklendi (kapalıyken açılışta hiç ağ isteği yapılmaz).
- **REST/MCP guard birliği (27.12.2026):** `/api/scan/*`, `/api/phone/command` ve araç tabanlı `borsam://bist30`/`borsam://watchlist` resource okumaları artık doğrudan `scanBist`/ham Relay yerine `runTool` akışını kullanır. Bütçe, dedupe, döngü, approval/proposal ve ortak hata/meta zarfı her yüzeyde de aynıdır; telefon ucu ve watchlist resource'u yalnız tam token + MCP telefon grubu komutlarını kabul eder. Yeni regression: `test/rest-guards.test.mjs`.

## 26.12.2026 v7.5.1 Sürümü (Dış test bulguları: çizim iddiası = ölçülen nesne sayısı)

- **P0 (en kritik):** çizim yanıtı artık `render {status, drawn, rendered, failed, means}` taşır. `status: empty` ise yanıt "hiçbir nesne çizilemedi" der (`render_empty`), `partial` ise "kısmi" der; hiçbiri "tamamı çizildi" diyemez. `meta.newDraw` yalnız gerçek yeni çizimde true.
- **P1 atıf:** `get_quote`/`get_candles` de `citation {symbol, asOf}` taşır (zaman dilimi yoksa `notApplicable:["timeframe"]`); `get_support_resistance`/`get_full_analysis` `asOf` = son barın kapanışı (diğerleriyle aynı); `evidence.tfScope` mevcut çağrıyı sayar.
- **P1 defter dürüstlüğü:** `get_session_digest` → `ledger {scope:"worker_isolate", persistent:false}`; boş digest "hiç çağrı yapılmadı" diye okunamaz. `analysis_before_draw` yalnız TF'deki ilk çizimde (advisory).
- **P2/P3:** sembol/TF anahtar normalizasyonu (`BIST:THYAO ≡ THYAO`), döngü ve bütçe zarfları `meta.claim` taşır, çizim yaşam döngüsü araçları önbellek dışı, `clear_drawings` silinen sayıyı raporlar.
- **Sözleşme:** `2026-12-25.a3` · protokol `2026-12-25.t2` (S7: render.status okuma kuralı).

## 25.12.2026 v7.5.0 Sürümü (Ajan Sözleşmesi + Manipülasyon Koruması + Ajan Konsolu)
- **AGENT-C1 (makine-okunur sözleşme):** `get_agent_contract` aracı, `borsam://contract` MCP resource'u ve kimlik gerektirmeyen `GET /contract.json` ucu **tek kaynaktan** aynı sözleşmeyi verir: `CONTRACT_VERSION = 2026-12-25.a1`, 29 aracın adı/parametreleri, bütçe limitleri, hata kodları, zarf şeması. Ajan kural uydurmak zorunda kalmaz.
- **AGENT-C2 (zarf ve şema tutarlılığı):** `tools/list` her araçta `title`, `annotations` (`readOnlyHint` / `destructiveHint` / `idempotentHint` / `openWorldHint`) ve `outputSchema` taşır; her yanıtta `ok`, `data`, `meta`, `warnings`, `error` alanları bulunur ve `structuredContent` zod ile doğrulanır.
- **AGENT-C3 (yanıltıcılık yasağı):** her yanıtta `meta.transparency = {adviceGiven:false, disclaimer, evidence[]}` gelir. Sözleşme seviyesinde yatırım yönlendirmesi yasaktır; `test/v75.test.mjs` (AGENT-C11) tüm yanıt metinlerini tarayıp "al/sat tut tavsiyesi" ve "kazanç garantisi" kalıplarını reddeder.
- **AGENT-C4 (maliyet bütçesi):** dakikalık kayan pencere — okuma `180`, telefon `45`, tarama `24` maliyet birimi. Aşılırsa iş **başlatılmaz**, `budget_exceeded` + `errorInfo.retryAfterMs` döner; `meta.budget` her yanıtta kalan bütçeyi gösterir.
- **AGENT-C5 (tekrar koruması):** aynı araç + aynı girdi 2 s içinde tekrarlanırsa yeni iş yapılmaz, `meta.deduplicated:true` + `dedupeReason:"recent_identical_call"` ve önbellekteki sonuç döner. Telefonu değiştiren komutlar 8 s cooldown ile korunur (`"mutation_cooldown"`) — ekranda çizim spam'i oluşmaz.
- **AGENT-C6 (kör döngü koruması):** aynı hatalı çağrı 120 s içinde 3 kez tekrarlanırsa `agent_loop_detected` üretilir ve `stopRepeat:true` ile ajan aynı hatayı sürmeye devam edemez.
- **AGENT-C7 (dürüst veri sağlığı + denetim izi):** `get_data_health` verinin analiz edilebilirliğini/eksiklerini (`analyzable`, `level`, `issues[]`) abartmadan raporlar; `get_session_digest` son çağrıları, maliyetleri ve tekrarları özetler (asla dedupe edilmez). Oturum defteri 6 saat TTL, en çok 300 oturum / 60 olay.
- **AGENT-C8 (yeniden kullanılabilir oturum başlığı):** `/mcp` yanıtları `Mcp-Session-Id` başlığı döndürür (`Access-Control-Expose-Headers` ile tarayıcıya açık); `/health` içinde `agent{}` bloğu (sözleşme sürümü, limitler, oturum sayısı) bulunur.
- **AGENT-C9 (tarama bütçesi kalibrasyonu):** `scanCostPerMinute` 12 → 24; BIST taraması artık dakikada 24 birim maliyetle sınırlandığı için ajan 20 taramayı tek dakikada tetikleyemez.
- **AGENT-C10 (bağlam şişmesi yok):** sürüm geçmişi tam `CHANGELOG` olarak her yanıta gömülmez; `meta.changelog` tek sürüm + `changelogUrl:"/changelog"` taşır. Tam geçmiş `GET /changelog` ucundan okunur (önceden her yanıt ~9 KB fazla bağlam harcıyordu).
- **GUI-01 (Ajan Konsolu):** Ayarlar → **Ajanlar için → Ajan Konsolu**: bağlantı durumu, sunucu adresi, izin profili, RTT ve saat sapması, 4 sayaç (istek/hata/doğrulanmış çizim/ortalama süre) ve son 20 aracın günlüğü (`araç · süre · ✓ nesne · hata kodu`). Günlük temizlenebilir, "Bağlan" ve "Köprü ayarları" kısayolları vardır; panel kapanınca 2 s'lik tazeleme zamanlayıcısı durur (boşa iş yapmaz).
- **GUI-02 (görsel/erişilebilirlik düzeltmeleri):** ikincil metin `--mute #8a93a6` (surface-2 üzerinde **5.65:1**, WCAG AA üstü), yatay `safe-area` payı, grafik ekranında klavye `:focus-visible` halkası, alarm rozeti 10.5 px, `.mcp-log-row` taşma koruması, `#toast` dokunuşu engellemiyor, dokunmatikte `.icon`/`.mini-ic` 38 px hedef, `prefers-reduced-motion` desteği, ilk açılışta sistem teması.
- **GUI-03 (ajan etkisi görünür):** ajan grafikte bir şey değiştirdiğinde (`draw_layer`, `draw_custom_sketch`, `clear/delete/undo_drawing`, `open_asset`, `manage_alerts`, `toggle_watchlist`) kullanıcıya kısa bildirim çıkar: "Ajan katman çizdi · doğrulandı · 3 nesne · 412 ms". Kullanıcı neyin ne zaman değiştiğini her zaman görür.
- **PKG-01 (paketleme aracı):** `borsam/tools/apk_imzala.py` artık gömülü sürüm/yol taşımıyor: `--surum 13` (versionCode = 13, versionName = `13.0`), `--taban/--www/--imza/--cikti` ile yollar, taban APK otomatik bulma ve **imza sonrası otomatik doğrulama** (v1 digest sayımı + v2 blok + manifest sürümü). Üretim deterministik: aynı girdi → aynı sha256.
- **GUI-04 (güven kalibrasyonu, S1–S6):** `verified` artık yalnızca **"nesne ekrana çizildi"** demek; yanıtın kendisi bunu söylüyor (`meta.claim.verifiedMeans`, `meta.claim.cannotSay`). Her yanıt `meta.claim` bloğu taşır: bu yanıt hangi iddiayı taşıyabilir, hangisini taşıyamaz. Çizim/ekran görüntüsü yanıtlarına `meta.evidence` eklenir (`authority: presentation_only`, `means`, `notMeans`, `scope`, `frameHash`).
- **GUI-05 (yeni kanıt kuralı):** aynı kare ikinci kez alınırsa `meta.evidence.redundant:true` + `newEvidence:false` + `redundant_frame` uyarısı; önbellekten gelen tekrar da aynı denetimden geçer. "Aynı kareyi tekrar aldım, teyit ettim" yanılsaması biter.
- **GUI-06 (zaman dilimi izolasyonu, S6):** çizimler **sembol + zaman dilimine özeldir**. Uygulama deposu `sembol#TF` anahtarıyla ayrılır (`restoreScope`), TF değişince önceki TF'nin çizimleri kaydedilir ve yeni TF'nin kendi kümesi yüklenir; eski sürümün sembol-bazlı kayıtları tek seferlik taşınır. Worker tarafında `meta.evidence.scope {symbol,timeframe,isolated:true}`, `evidence.tfScope`, `get_session_digest.drawingsByTf` ve `frameSeen`/`analysisSeen` kayıtları TF'ye göre tutulur — 15dk çizimi günlük grafik için kanıt sayılmaz.
- **GUI-07 (analiz önkoşulu):** aynı sembol+TF için oturumda analiz çağrısı yapılmadan çizim yapılırsa `analysis_before_draw` uyarısı + `suggestedNext` (`get_support_resistance`) döner; çizim **engellenmez**, yönlendirilir.
- **SKILL-01 (`/skill.md`):** dışarıdaki bir ajan tek HTTP isteğiyle skill paketini alır: ne zaman kullanılır / kullanılmaz, bağlantı, güven protokolü (S1–S6), 3 tarif, 40 araç grubu, limitler ve çıktı sözleşmesi. Yeni yetki vermez; `/contract.json` ile aynı protokol sürümünü taşır (`2026-12-25.t1`).
- **Test kapısı:** kök `npm test` → **88/88** (`test/v75.test.mjs`: AGENT-C1…C24). Uygulama `borsam npm test` → **115 test (113 pass + 2 skip)** (`test/v75.test.mjs`: AJAN-UI-1…7 + AJAN-PKG-1/2).

## 25.12.2026 v7.4.0 Sürümü (Sessiz Varsayılan Yok + Çizimde Piksel/Kontrast Doğrulaması)
- **P0 (BOR-01/02/03):** Geçersiz `timeframe` artık sessizce `D`'ye düşmez: `{ok:false, reason:"invalid_enum", code:"invalid_timeframe", allowed:[10 değer]}`; `timeframeRequested` ham girdiyi taşır. `universe`/`preset` için `allowed` listesi, taşan filtreler için `filter_out_of_range` uyarısı ve `filtersApplied` içinde uygulanan değer.
- **P1 (BOR-05/18):** Günlük BIST barının kapanışı **18:10 TR** (`barCloseEstimate`), `time+24s` hatası bitti; `asOf` = bar açılışı, `lastBarClosedAt` = seans kapanışı, `barCloseEstimated` / `barCloseInFuture` + `live_bar_close_in_future` uyarısı, `closesInMs`.
- **P1 (BOR-13/14/24/26):** `barsAvailable` anlamları ayrıldı (`seriesLength`, `returned`, `indicatorBars`, `loadedBars`), `series{barIndexBase:"cloud"|"phone", firstBarTime, lastBarTime}`; `capture_chart_image` metası `viewport{...}` + `ageThresholdMs` taşır.
- **P1 (BOR-15/33/16/17/32):** `zoneId` dilim önekli (`15-D-…`), bölge genişliği ≤ 1,2×ATR (`lowConfidenceZone`, `originalLow/High`), `scoringProfile:"full-v2"` + `scoreBreakdown{baseline,parts,penalty,cap,raw,…}`, `islemSenaryosu` yön/invalidation.
- **P1 (BOR-27…BOR-30/43):** `scan_bist` presetleri gerçek filtre, `presetConfig`/`filterBounds`/`filtersApplied`, `rows` + `breadth` + `tieGroup`, `timeframe` desteği; REST `/api/scan/{universe}?tf=…` aynı doğrulamayı kullanır.
- **P1 (BOR-07/08/09/10/37/38/39/41):** Çizim sayaçları ayrıldı (`drawn`/`drawnNow`/`canvasObjects`), `span`/`labelAnchor`/`maxLines` sıkı doğrulanır, `degenerate_geometry` reddedilir; level çizgisinde sağ eksen fiyat etiketi, bölgede %22 dolgu + ince kenar, senaryo etiketleri çakışmadan yerleşir, rozet metni WCAG AA kontrastıyla çizilir.
- **P2 (BOR-12/23 + DRAW-01):** `llms.txt`/`llms-full.txt` her çizim türü için çalışan örnek, tarama satır şeması, barsAvailable sözlüğü, skor modeli + cap, preset eşikleri ve zaman tabanlı koordinat tavsiyesiyle güncellendi. Çizim araçları `@napi-rs/canvas` ile **gerçek tuvale** çizilip piksel + renk + kontrast ölçümüyle doğrulanıyor (`borsam/test/draw-visual.test.mjs`).
- **Test kapısı:** kök `npm test` → **64/64**, uygulama `borsam npm test` → **106 test (104 pass + 2 skip)**. Yeni: `test/v74.test.mjs` (DATA-09, SCAN-10, CONS-10, PHONE-13/14/15) + `DRAW-01`.

## 25.12.2026 v7.3.0 Sürümü (Tek Motor Çizim + Yıkıcı Olmayan Yaşam Döngüsü + Sıkı Doğrulama)
- **P0 (Ekran Projeksiyonlu Vektörel Çizim + Aynı Kare Doğrulama):** Telefonda `AutoDraw.sketch` / `AutoDraw.run` her noktayı `pointToScreen` (`bar→x`, `price→y`) ve `computeScreenGeometry` ile gerçek ekran piksellerine çevirir; `arrow` (`zIndex: 10000`, `arrowRight: true`), `line`, `channel`, `fib`, `scenario` (`SON`), `path` (2 nokta), `note` görünür tuvale çizilir ve aynı karede piksel/nesne doğrulamasıyla `verified: true|false` döner. `phoneRenderConfirmed` YALNIZCA `verified: true` iken `true` olur.
- **P1 (Plan + B1 Bölge Tutarlılığı + Kapalı Seans):** `draw_layer("plan")` yönlü uzun/kısa örnek plan çizer, görünür alan kırpması ve `<60` mumda temiz `no_pattern` döner. Bulut ve telefon `zoneId` ile birebir aynı `zoneSet` kullanır. Kapalı BIST seansında sahte `stale: false` + `ageMs` alanı.
- **P2 (Aktif TF Bar Doğrulama + Kanal İpucu):** `barsAvailable` aktif timeframe'e göre doğrulanır; eksik `channel` için `needs_from_to_through` + `hint` + örnek payload.
- **P3 (Sürüm & Gözlemlenebilirlik):** `/health`, `initialize`, `get_market_status`, `get_phone_status`, `/openapi.json` uçlarında ayrı `version`, `workerVersion`, `appVersion`, `build`, `schemaVersion`, `changelog`, `releaseNotes`.
- **Tam Denetim:** Android `gradle.properties` + wrapper geri yüklendi, `open_asset` TF bar bekleme, MCP imleç animasyon iptali, `barSpanMs` hafta sonu düzeltmesi, `e.message` koruması, `PhoneRelay` `ping→pong` RTT/saat sapması takibi.

## 24.12.2026 Tespit Listesi (A1–E4) — Tamamlandı
- **A1–A3 Çizim:** `line`/`level` artık `points[]` ile sessizce atlanmıyor; yeni `arrow` türü (`points`, `color`/`semantic`, `dashed`, `labelPosition`, `probability:0.25` → `"%25"`) eklendi. `render_failed` yanıtı `failedIndex`, `reason` (`unsupported_kind|bad_bar|out_of_range`), `field`, `processed`, `skipped` içerir. `open_asset` zaman dilimi uygulanamadığında `ok:true`, `timeframeApplied:false`, `warnings` döner.
- **B1–B4 Tutarlılık:** `draw_layer("destek")` ve `get_full_analysis` tek `zoneSet`/`supportResistance` motorunu kullanır (`zonesFrom`, `barsUsed`, `asOf`). `degisim.mum1 == sonMum.degisimYuzde == performans.gunluk` (`base:"prevClose"`, `barClosedAt`). Skor bileşenleri `[0,max]` clamp, negatif trend ayrı `penalty`. Bollinger 5 bantlı `durum` etiketi.
- **C1–C3 Veri Kalitesi:** `volume=0, O=H=L=C` yer tutucu barlar gösterge/hacim/skordan çıkarılır (`syntheticBarsExcluded`, `cleanTailApplied`); `asOf` son **kapalı** bar kapanışıdır (`sessionOpen`, `sessionClose`, `lastBarClosedAt`); endeks hacmi yoksa bileşen `null`, `dataQuality:"volume_missing"`, skor yeniden normalize, etiket `"(hacim verisi yok)"`.
- **D1–D7 Protokol:** Ortak `ok/data/meta/warnings/error` zarfı (`get_quote` dahil); `capture_chart_image` metası `content[1]` + `_meta`, gerçek `deviceClock`/`chartClock`, `stale` kuralı; `/health` yapılandırma yoksa `503 {ok:false,configured:false,reason:"MCP_TOKEN missing"}`; 401 → JSON-RPC `-32001` + `WWW-Authenticate: Bearer realm="borsam"`; Cloudflare 1010 için `workers.dev` BIC sınırı, açık `User-Agent` ve custom domain/route önerisi dokümante edildi; tüm telefon çizim araçları `{ok,symbol,timeframe,drawn,rendered,warnings}`; boş desen `ok:true, reason:"no_pattern"` ile hatadan ayrılır.
- **E1–E4 Kullanılabilirlik:** `draw_layer` `minTouches`, `exclude`, `maxDistancePct`; ≥%70 örtüşen bölgeler birleşir (`"FVG+OB 11.735–11.962"`), trend/kanal sınırı çift çizilmez; `color` hex veya `semantic:"bull|bear|neutral"` + otomatik renk kuralı; `bar` mutlak indeks, `barsBack`/`barsForward` göreli, aralık dışı `render_failed`.
- **F Regresyon Kapısı:** `npm test` içindeki `npm test` (55 test) her deploy öncesi çalışır: 26 araç, `/health`, skor eşitliği, SR eşitliği, `yapi` + piksel teyidi, 4 çizim türü, kare metası, kapalı bar hacmi, `degisim`, Bollinger, negatif bileşen yok, tüm araçlarda `meta`.

## v7.1 Doğrulanmış İyileştirmeler
- **Tek veri serisi:** `get_full_analysis`, `get_scorecard`, `get_support_resistance` ve `scan_bist` artık aynı 220 mumluk temizlenmiş seri ve `full-v1` skor profilini kullanır (aynı hisse için farklı skor/EMA/temas sayısı kalktı).
- **Skor kalibrasyonu:** Hacim teyidi yokken tavan skor 85 ile sınırlanır; `confidence`, `volumeConfirmed`, `capped` eklenir.
- **Çizim doğrulaması:** `draw_layer` / `draw_custom_sketch` yanıtında `drawn` + `rendered` nesne sayısı döner; 0 ise `isError: true`, `render_failed`. APK tarafında `pxToPoint(..., 'price')` düzeltmesiyle `yapi` (YT/YD/AT/AD) etiketleri görünür olur.
- **Kare metası:** `capture_chart_image` artık `capturedAt`, `deviceClock`, `timezone`, `frameHash`, `stale` döndürür.
- **Kullanım kolaylığı:** `draw_layer({"layer":"clean"})` ön ayarı, `clipToViewport` (varsayılan true), zayıf trend kesikli çizim, `draw_custom_sketch` için bar indeksi/kimliksiz nokta normalizasyonu.
- **İstemci uyumu:** Cloudflare 1010 için `/llms.txt` ve `/guide` içinde açık `User-Agent` notu (ör. `curl/8.5.0`); tüm araçlarda `ok` + `meta` alanları.

> **Not:** `borsam-v7.apk` değiştirilmedi; telefon tarafı düzeltmeleri yeni APK derlenip yüklendiğinde etkinleşir. Temiz kaynak paketi Google Drive'da (`borsam-v7-kaynak.zip`) güncellendi.

## Özellikler
- **7/24 Bulut Araçları:** `search_assets`, `get_market_status`, `get_quote`, `get_candles`, `get_full_analysis`, `get_scorecard`, `get_support_resistance`, `get_structure`, `get_fvg`, `get_order_blocks`, `get_patterns`, `get_fibonacci`, `get_trendlines`, `scan_bist` (`BIST 30` / `BIST 50`), `get_data_health`, `get_session_digest`, `get_agent_contract` — bulut ve telefon araçlarıyla toplam **40 araç**.
- **Telefon Canlı Kontrol Araçları (`wss://.../ws/phone`):** `open_asset`, `draw_layer`, `draw_custom_sketch`, `clear_drawings`, `capture_chart_image`, `get_watchlist`, `toggle_watchlist`, `manage_alerts`.
- **Otomatik Yahoo Yedeği:** Cloudflare IP'si Yahoo'da kısıtlanırsa istek otomatik olarak bağlı telefon üzerinden geçirilir.
- **Kendinden Açıklamalı Kılavuzlar:** `/llms.txt`, `/llms-full.txt`, `/guide`, `/openapi.json`, `/contract.json`, `/skill.md`, `/changelog`, `/health`.
- **Ajan Korumaları:** dakikalık bütçe, aynı çağrı tekrarı engeli, çizim cooldown'ı, kör döngü tespiti, `meta.transparency` ile tavsiye yasağı ve kanıt listesi.
- **Güvenlik:** `MCP_TOKEN` (tam yetki + telefon köprüsü) ve isteğe bağlı `READONLY_TOKEN` (yalnızca okuma/analiz).

## Sürüm Dağıtımı — GitHub + Drive (zorunlu çift kayıt)
Her sürümde aşağıdaki üç dosya **hem GitHub Releases** etiketine **hem Google Drive** klasörüne yüklenir; sürüm notlarına **sha256 + md5** yazılır. Ayrıntılı akış: `SURUM-DAGITIMI.md`, otomasyon: `scripts/yayinla.sh`.

| Dosya | GitHub | Drive |
|---|---|---|
| `borsam-v<build>.apk` (varsa imzalı APK) | Release + `dagitim/v<version>/` | Drive dosyası |
| `borsam-v<version>-kaynak.zip` | Release + `dagitim/v<version>/` | Drive dosyası |
| `borsam-worker-<version>.zip` | Release + `dagitim/v<version>/` | Drive dosyası |

**v7.9.1 APK (build 23, imzalı release):** GitHub Release `v7.9.1` · asset `borsam-v23.apk` · 5.589.468 bayt · sha256 `c8cccd73c5c56040edda0758b8b59c682c54a6dfdb451e021961755ba5172814` · md5 `0b315dbb69a8285b1cc3bc3ad98b8dc5` · koşu `apk-release.yml` (etiket tetiklemeli, 15 adım yeşil) · imza sertifikası v2+v3 = kalıcı kimlik `DC:FA:74:86:…:8C:D7` (`borsam/tools/apk_imza_dogrula.py` ile CI'da ve yerelde bağımsız doğrulandı). Sağlama toplamları Release'teki `borsam-v23.apk.sha256md5.txt` asset'inde de yazılıdır.

**v7.5.0 APK:** `borsam-v13.apk` · 5.279.059 bayt · sha256 `e1acc3a8a0d3366fb6659054c95b5621f3b630520fdf9901837d06f507bbb0c8` · paket `tr.borsam.app` · versionCode 13 / versionName 13.0 · v1+v2+v3 imza doğrulandı.

- **GitHub Releases:** <https://github.com/keremtulu44/Borsam/releases>
- **Drive klasörü:** `1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR`
- APK imza kimliği (kurulu sürümle aynı olmalı): `CN=Borsam`, sha256 parmak izi `DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7` — **build 17'den (2026-12-26) itibaren geçerli olan anahtar**; 23–26 Aralık APK'ları (build ≤17) ayrı bir anahtarla (`3D:E1:…:88:F0`) imzalanmıştı, o anahtar artık kullanılmıyor (Drive'daki `borsam-imza.zip` yedeği tarihsel kayıt olarak duruyor).

## Kurulum (2 Yöntem)

### Yöntem 1 — Tarayıcıdan (GitHub + Cloudflare Dashboard)
1. Bu klasörü **yeni bir GitHub reposuna** yükle.
2. `https://dash.cloudflare.com/` → **Workers & Pages → Create → Import a repository** ile repoyu seç.
3. Proje ayarlarını varsayılan bırak (**Deploy command:** `npx wrangler deploy`, `wrangler.toml` otomatik okunur).
4. Deploy bittikten sonra Worker → **Settings → Variables and Secrets → Add** bölümünden:
   - Tip: **Secret**, Ad: **`MCP_TOKEN`**, Değer: güçlü bir şifre (ör. 32+ karakter rastgele metin)
   - *(Opsiyonel)* Tip: **Secret**, Ad: **`READONLY_TOKEN`**, Değer: ayrı okuma şifresi
5. Sağ üstteki sabit URL'yi kopyala (ör. `https://borsam-mcp.SENINADIN.workers.dev`).

### Yöntem 2 — Bilgisayardan (Wrangler CLI, 3 Komut)
```bash
npm install
npx wrangler login
npx wrangler secret put MCP_TOKEN
npx wrangler deploy
```

### Cloudflare preview ve 1010

- Yerel Worker/DO kontrolü: `.dev.vars` içinde test token'larını tanımlayıp `npm run dev -- --local` çalıştırın. `.dev.vars` Git'e eklenmez.
- Canlı deploy yapmadan config + bundle kontrolü: `npm run cf:check` (yalnız test ve Wrangler dry-run).
- Preview: `npx wrangler preview --name SENIN_DALIN --ignore-base-config`. Preview secret'ları ayrıdır; ör. `npx wrangler preview secret put MCP_TOKEN --name SENIN_DALIN`. Önce parent Worker'ın hesabınızda oluşturulması gerekebilir.
- `workers.dev` üzerinde Browser Integrity Check Cloudflare tarafından kapatılamaz; dashboard'da yapılacak skip kuralı burada işe yaramaz ve 1010 Worker'a ulaşmadan döner. HTTP istemcilerinde uygulamanızı tanıtan açık bir `User-Agent` kullanın. Tarayıcı WebSocket API'si bu başlığı doğrudan ayarlayamaz; telefon köprüsünde güvenilir çözüm kendi custom domain/route kullanmaktır.

## Borsam APK'yı Bağlama
1. Borsam v7 → **Ayarlar → MCP Köprüsü**
2. **Sunucu URL:** `https://borsam-mcp.SENINADIN.workers.dev`
3. **MCP Token:** `MCP_TOKEN` değerin
4. **İzin Profili:** `Grafik & Alarm` (önerilen)
5. **Bağlan**'a dokun — bildirim çubuğunda **"Borsam MCP · Bağlı · Durdur"** görünür.
6. **Ayarlar → Ajanlar için → Ajan Konsolu**'ndan ajanın ne yaptığını canlı izle (araç günlüğü, doğrulanmış çizim sayısı, RTT).

## Test
```bash
curl https://borsam-mcp.SENINADIN.workers.dev/health
curl https://borsam-mcp.SENINADIN.workers.dev/llms.txt
curl https://borsam-mcp.SENINADIN.workers.dev/contract.json   # ajan sözleşmesi (kimlik gerekmez)
curl https://borsam-mcp.SENINADIN.workers.dev/skill.md        # skill paketi (ne zaman + protokol + tarifler)
```

Yerel testler: kök `npm test` (133 test); uygulama testleri için `cd borsam && npm ci && npm test` (311 test: 309 pass + 2 canvas skip).

Uygulama paketi dört ek kapı içerir:
- `test/ux-visual.test.mjs` — tembel grafik motoru, tema token/kontrast (WCAG tablosu), yeni görsel kimlik (mor-indigo yerine mürekkep + altın + çelik mavisi), iskelet, toast kuyruğu, alarm bandı, çizim HUD’u, **40/44px dokunma hedefi**, **10.5px yazı tabanı**, `#dock` tek `z-index` ve HUD genişlik sınırı gibi statik sözleşmeler.
- `test/drawing-edit.test.mjs` — çizim düzenleme çekirdeği: z-sırasına göre isabet, mum seviyesine mıknatıs, klavye adımı, değişiklik özeti, kopya/katman ve grup kuralları (saf fonksiyon testleri).
- `test/app-smoke.test.mjs` — `happy-dom` üzerinde uygulamayı **gerçekten yükleyip** ana ekranı, görünüm geçişlerini, tembel Vela yüklemesini ve yeni görsel bileşenleri çalıştırır.
- `test/drawing-style-ui-events.test.mjs` / `test/touch-drawings.test.mjs` — panel olayları (draft → Uygula, güvenli kapatma) ve dokunmatik katmanın seç/sürükle/büyüt sözleşmesi.

## APK İmza Kimliği (Signing) — KALICI KURAL

- **Kalıcı imza build 17'den (2026-12-26) itibaren geçerlidir; bundan sonraki tüm APK'lar bu imzayla derlenir ve güncellenir. İmza bir daha değiştirilmez** (değişirse telefonda kaldır/kur gerekir).
- Sertifika SHA-256: `DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7` (alias `borsam`, RSA-4096, geçerlilik 2026–2054).
- Anahtar repo içinde `borsam/imza/` altında durur (`borsam.jks` + `imza.properties`; kullanıcı kararı 2026-12-26: kişisel kullanım, repo herkese açık olsa da anahtar paylaşımı sorun sayılmıyor). GitHub Actions secret'ları (`KEYSTORE_B64` / `KEYSTORE_PROPS_B64`) tanımlıysa workflow onları kullanır, yoksa repodaki kopyayı. Drive'da ayrıca özel yedek vardır (`Borsam-imza-secretlari.txt`).
- İmzalı derleme (bu dal için kurulan yol): **`v*` etiketi push'la** → `.github/workflows/apk-release.yml` `assembleRelease` koşar, imza sertifikasını doğrular, APK'yı Release asset'i olarak asar. Sürüm kodu elle verilmez, `src/lib/version.js → APP_BUILD`'ten okunur.
  ```bash
  git tag -f -a v7.9.1 -m "Borsam 7.9.1 (build 23)" && git push -f origin refs/tags/v7.9.1
  ```
  Eski yol (Actions → **Android APK (debug)** → Run workflow → `release=true`, `surum=<kod>`) hâlâ vardır; ama `workflow_dispatch` yetkisi olmayan token'larda 403 verir ve `release: published` olayı iş akışını **varsayılan daldan** okur — bu yüzden etiket yolu esas alınmıştır. Workflow secret'ları `borsam/imza/` altına açar ve `assembleRelease` derler (`borsam/android/app/build.gradle` içindeki `borsam` signingConfig).
- Eski durum: build ≤16 CI *debug* APK'ları geçici debug anahtarıyla imzalıydı — o anahtar her CI koşusunda yenilenir ve **artık kullanılmayacak**; imzalı build-17'ye geçişte tek seferlik kaldır/kur gerekir, sonrası hep bu imzayla güncellenir.
- Kural (kullanıcı kararı, 2026-12-26): Anahtar repoda durur; kişisel kullanım olduğu için paylaşımı sorun değil. Anahtar kaybolursa uygulama kimliği kalıcı olarak değişir — Drive yedeğini koru.
- İlk kalıcı imzalı sürüm: **build 17** (7.6.1, 2026-12-26) — APK (Drive): https://drive.google.com/file/d/1591_kNv1-2ghW3cK7oO0twtR-CgJNd_8/view?usp=drivesdk · sha256 `dbd0cc2b580863d55ac7f2210bd7c3dcac50c67a58fb415f1c3886e19b6b0ad3` (6.045.849 bayt). Sertifikası yukarıdaki kalıcı kimlikle birebir aynıdır; telefona bu sürümden itibaren kaldır/kur gerekmez, güncellemeler üstüne kurulur.
