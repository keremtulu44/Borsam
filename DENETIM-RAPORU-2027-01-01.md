# Borsam — Kapsamlı Denetim ve Onarım Raporu (01.01.2027)

**Kapsam:** Worker MCP sözleşmesi / guard'ları + Android uygulaması (çizim, asistan, depolama), dengeli.
**Yöntem:** Okuma → şüphe → **çalışan probe ile kanıt** → onarım → kalıcı test kilidi → üç kapı (kök `npm test`, `borsam npm test`, `vite build`).
**Dal:** `arena/27a01c07-borsam` · 5 commit · push **yapılmadı** (kullanıcı kararı).
**Sürüm kimliği değişmedi:** 7.9.0 / build 22 / şema `2026-12-26.v7` / sözleşme `2026-12-27.1`. Bu tur yalnız **onarım** içeriyor; APK/Worker yayını için kimlik yükseltmesi ayrıca gerekir (bkz. §6).

## 0. Kapı sonuçları

| Kapı | Önce | Sonra |
|---|---|---|
| Kök `npm test` (Worker) | 133 pass | **172 pass / 0 fail** (+39 yeni test) |
| `borsam npm test` (uygulama) | 328 koşu / 326 pass / 2 skip | **354 koşu / 352 pass / 2 skip (canvas) / 0 fail** |
| `vite build` | ✓ | ✓ (355 modül) |

Yeni test dosyaları: `test/agent-ledger.test.mjs` (12), `test/protocol-surface.test.mjs` (15), `test/alert-contract.test.mjs` (7), `test/doc-identity.test.mjs` (5), `borsam/test/alert-parity.test.mjs` (3), `borsam/test/storage-save.test.mjs` (6), `borsam/test/autosave.test.mjs` (10), `borsam/test/autosave-wiring.test.mjs` (7).

## 1. Worker / protokol bulguları (W1–W12)

| ID | Bulgu (kanıtlanmış) | Etki | Onarım | Kilit |
|---|---|---|---|---|
| **W1** | Dakikalık bütçe **sabit pencere** idi; ölçüldü: 61 sn içinde 360 birim = **2× limit** | Kota koruması kâğıt üstünde | Kayan pencere + kapanan dakikanın sarkan payının devralınması; `meta.budget.model:'sliding'`, `carriedUsed`, `windowMs` | `agent-ledger` W1 |
| **W2** | Defter TF anahtarı `timeframeKey` kendi kopyasındaydı: `1h → 1` üretip **1 dakikalık** dilimle çarpıyordu | S6 TF izolasyonu ve `analysis_seen`/`drawsByTf`/`frameSeen` yanlış anahtarda; çizim-öncesi analiz kanıtı kayboluyordu | Anahtar paylaşılı `normalizeTimeframe`'e bağlandı (birebir parite assert'i) | `agent-ledger` W2 |
| **W3** | 40 araçtan 19'u `meta` iddia sınıfındaydı — `scan_bist` "skor diyemem" diyor ama skor üretiyordu | İddia denetimi deliniyordu | Yeni sınıflar `dataset` / `mutation_record` / `series`; atıf bloğu (universe+timeframe+scannedAt); tanımsız araç **fail-closed `unclassified`** | `agent-ledger` W3 |
| **W4** | `prompts/get` argümanı doğrulanmıyordu — 27 KB rastgele metin ve enjekte ifade ajanın talimat kanalına aynen geçiyordu | Prompt enjeksiyonu + bağlam şişirme | `promptSymbol`: uzunluk tavanı 24, `^[A-Z0-9:._-]+$`, katalog doğrulaması, geçersizse `-32602`, boşsa eski varsayılan (`THYAO`) | `protocol-surface` W4 |
| **W5** | Tek JSON-RPC batch isteği **sınırsız** unsur alabiliyordu | Bütçe sayacı dışı CPU/bellek amplifikasyonu | Tavan 16 (`MCP_MAX_BATCH` ile yükseltilebilir); aşım 413 + `-32600` + `errorInfo{stopRepeat,maxBatch,received}` | `protocol-surface` W5 |
| **W6** | `/api/tv/*` uçları `runTool` dışında → bütçe/döngü/denetim izi yok; `/api/analyze` ham `JSON.parse`; ETag ham sembol başlığı; 500'ler iç mesaj sızdırıyordu | Kota atlatma, header enjeksiyonu, bilgi sızıntısı | `tvGuarded()` (bütçe + döngü + defter, 429 `budget_exceeded`), `analyze → restTool`, ETag `W/"c-[A-Za-z0-9._:-]*"` (304 korundu), hata gövdeleri `ok:false`+sabit `code` (unauthorized/forbidden/method_not_allowed/unknown_endpoint/relay_not_configured/internal_error), stack yalnız `console.warn` | `protocol-surface` W6 + 304 testi |
| **W7** | Dedupe önbelleğinde TTL/boyut sınırı yoktu | Tek devasa yanıt izolat belleğini doldurabiliyordu | 220 KB/zarf tavanı (aşan önbelleğe alınmaz), 5 dk TTL, adet tavanı, sayaçlar `get_session_digest.cache` + `suggestions` | `agent-ledger` W7 |
| **W8** | Worker alarm taraması heuristifti: `condition === 'above' ? >= : <=` → **'above' olmayan her şey 'below'** | Bozuk/yabancı kayıt buluta karışırsa alarm **ters yönden** tetiklenip yedekten **kalıcı siliniyordu** | Yeni `shared/alert-contract.js` (`2027-01-01.a1`): koşul beyaz listesi, tanınmayan koşul tetiklemez ve silinmez (`invalid`), olay/metin tek kaynak; `borsam/src/alerts.js` ve `relay-do.js` aynı modülü import eder; kota çekmeleri 4'lü havuz | `alert-contract` (7) + `alert-parity` (3) |
| **W9** | `webSocketClose`: attachment'ı okunamayan soket kapanınca tag'siz kalıp **tüm** bekleyen komutleri iptal ediyordu | Ajan komutları sahte "bağlantı kapandı" → 504 | Sahipliği bilinmeyen komuta dokunulmaz (`if (!tag && p.wsTag) continue;`); kendi komutu olan soket için 504 korundu | `protocol-surface` W9 ×2 |
| **W10** | `/api/candles/%E0%A4%A` → `decodeURIComponent` URIError → 500 | Çökme/zar bozulması | `decodePath` güvenli + 400 zarfı | `protocol-surface` W10 |
| **W11** | **Boş seri `ok:true` + `barsAvailable:0` + `error:null` dönüyordu** (probe: HTTP 429 / çöp gövde / `chart.error` / throwing source) | Ajan veri yokluğunu **"destek/direnç yok, trend nötr"** diye piyasa gerçeği olarak sunar — S1 ihlali, en tehlikeli sınıf | `analyzeFor` ve `get_candles` boş seride `data_unavailable` (retryable) atar; **açık `from/to` penceresinin boş dönmesi meşru sonuç olarak korundu** | `protocol-surface` W11 ×3 |
| **W12** | `FETCH_FN` sözleşmesi belirsizdi: testler `Response` dönüyor, `getBars` çözümlenmiş JSON bekliyordu → **stub'lı testler veri yolunu hiç çalıştırmıyordu** | Yanlış-yeşil test yanılsaması (W11'in bu kadar uzun yaşama sebebi) | `resolveGrabbed()`: Response/JSON iki biçim de kabul; non-ok durum ve `chart.error` artık yutulmaz, `data_unavailable` üretir | `protocol-surface` W12 |

> W11/W12 birlikte okunmalı: W12 kapanmadan veri yolu testleri gerçek davranışı görmüyordu; W12 kapanınca W11'in üretimde de geçerli olduğu doğrulandı (`chart.error` ile 200 dönen kota yanıtı).

## 2. Uygulama katmanı bulguları (A1–A2)

| ID | Bulgu | Etki | Onarım | Kilit |
|---|---|---|---|---|
| **A1** | `ui-helpers.save()` **her hatayı `catch {}` ile yutuyor** | WebView kotası (~10 MB) dolunca veya dairesel veri serialize edilemeyince çizimler sessizce kaybolur; kullanıcı "kaydoldu" sanır → **kullanıcı verisi kaybı** | `save()` `{ok, reason}` döner (`quota \| serialize \| unavailable`); `classifyStorageError` (QuotaExceeded / NS_ERROR_DOM_QUOTA / code 22/1014); `setStorageFailureListener` → 60 sn cooldown'lu **"Kaydedilemedi"** uyarısı + Ayarlar eylemi; sayaç `manage_indicators` teşhisinde `storage` alanında; `localStorage` olmayan ortamda çökme yok | `storage-save` (6) |
| **A3** | `keep()` bekçilerden birine takılınca (transaction derinliği / sembol geçiş penceresi / TF yüklenmeden önce) çizim olayı **hiçbir şey yapmadan düşüyordu ve yeniden denenmiyordu**; kapanışta veya sayfa gizlenirken yazan akış, periyodik yedek yazım yoktu | Kullanıcı çizimi ekranda görür, kayıtta yoktur → “çizdiğim grafikler kayboluyor, son bıraktığım kalıyor” | Yeni `borsam/src/autosave.js`: yazılamayan kayıt **kirli** kalır ve debounce 500 ms / maxWait 3 sn / interval 15 sn ile yeniden denenir; `visibilitychange(hidden)` + `pagehide` + `blur` → anında flush; transaction commit `settle()` ile çift yazma yok; `#save-state` rozeti (kaydedildi / kaydediliyor… / kaydedilemedi, aria-live + reduced-motion) | `autosave` (10) + `autosave-wiring` (7, happy-dom) |
| **A2** | Dizi beklenen anahtarlar (`alerts/recent/pine/agentIndicators/agentPine/drawingTemplates`) bozuk kayıtta (nesne/sayı/kinik JSON) `TypeError` üretiyordu | Uygulama açılışında/ajan eyleminde çökme | `loadList()` biçim doğrulaması → boş dizi; 11 çağrı noktası taşındı | `storage-save` A2 |

**Kodda `DENETİM 2027-01-01` imzaları** bırakıldı (W ve A numaralarıyla) — satır bazında rapora bağlanabilir.

## 3. Denetlenip **temiz** çıkan alanlar (değişiklik yapılmadı)

- **Asistan onay akışı fail-closed:** probe çıktıları — süresi dolmuş proposal `proposal_expired`; yanlış kapsam `scope_mismatch`; eşzamanlı çift onay `proposal_inflight` (executor 1 kez); alt işlem hatası `operation_failed`; 12 eylem tavanı `too_many_actions`; salt-okunur eylemler onaysız çalışır ama `mutationApplied:false`.
- **Çizim transaction/rollback:** kapsam kilidi (`transaction_conflict`), persistence derinliği `finally`de çözülüyor, `preSnapshot` kapsam doğrulaması, history-safe rollback (`rollback_scope_unsafe`, `rollback_history_unsafe`, `rollback_untracked_mutation`, `rollback_history_exhausted`), rollback başarısızsa proposal `applying` bırakılıyor (yanlış "geri alındı" iddiası yok).
- **XSS:** sohbet/marka metinleri `esc()` ile kaçırılıyor; `innerHTML` akışı yok; `eval`/`new Function` yok.
- **İmza kimliği:** build 17/18'den beri kalıcı sertifika (`DC:FA:74:86:…:8C:D7`), `apk_imzala.py` korunuyor.
- **Zar kararlılığı:** `ok/data/meta/warnings/error` + `structuredContent` aynı içerik; `meta.transparency` ve `meta.budget` her yolda dolu.
- **`showAlarmBanner` içindeki tuhaf görünen `: ''` satırı:** parantez dengesi doğru, davranış istenenle birebir — **dokunulmadı** (gereksiz diff/risk).

## 4. Doküman / kimlik sürüklenmesi (W-doc)

Bulunan: README `v7.7.0 / build 20`, `SURUM-DAGITIMI` tablosu `7.7.0/20 + 2026-12-26.a4`, `AJAN-PROMPTU*.md` "29 araç + 2026-12-25.a1" — paket ve `version.js` ise **7.9.0 / build 22 / 40 araç / 2026-12-27.1** diyordu. Dışarıdaki ajan bayat yüzeyle çalışıyordu.
Onarım: dört doküman + `borsam/README.md` güncellendi ve kalıcı bekçi olarak `test/doc-identity.test.mjs` eklendi: kaynaklardan (iki `version.js`, iki `package.json`, `approval-contract`, `MCP_TOOLS`) okur, dokümanlarda arar, bayat araç sayısı/sözleşme izini reddeder. **Sürüm yükseltirken doküman unutulursa build kırılır.**

## 5. Kalan riskler / açık işler (bilinçli olarak bu turda yapılmadı)

1. **Vela 0.11.7 yükseltmesi** — planda "ayrı iş" kararı var; bu tur 0.11.x davranışını korudu (`fromJSON` history silently drops → fail-closed rollback yolu bunu varsayıyor). Yükseltmede `rollback_*` kodlarının yeniden doğrulanması gerekir.
2. **Pine/AGPL ticari dağıtım kapısı** — hukuki karar bekliyor; release gate olarak duruyor. Kod tarafında `attribution`/NOTICE izleri korundu.
3. **Push / backend alarm vaadi** — `push` yapılıp yapılmayacağı ve gerçek cihaz alarmı bu turda **sözleşmeye alınmadı** (kullanıcı kararı: push yok).
4. **Çizimler bulut yedeğinde değil:** `buildUserBlob()` yalnız `watch/alerts/recent/settings/pine` gönderiyor — **`draw.*` anahtarları cihazda**. Cihaz verisi silinirse/telefon değişirse çizimler gitmez; kota dolması riskini de besliyor. Kapsamlı teklif §8.
5. **APK/CI doğrulaması bu sandbox'ta yapılamadı:** `@capacitor/cli@9.2.1` node ≥24 istiyor, sandbox node v22.22.3 → `cap sync`/gradle yolunu burada çalıştırmadım. `vite build` ✓ ama **cihaz runtime doğrulaması (browser/Android) bekliyor** — plandaki kapı gibi.
6. **W11 davranış değişikliği müşterileri etkiler:** `/api/analyze`, `/api/candles` ve analiz araçları boş veride artık 200+`ok:true` yerine **400 + `data_unavailable`** döner. Eski davranışa bağımlı harici betik varsa `ok` alanına bakmalı (zarf yine okunabilir). Uygulama tarafı `rest.js` hata zarfını zaten tolere ediyor; 328 uygulama testi bunu doğruluyor.
7. **Dedupe önbelleği TTL'i (5 dk) sabit** — çok uzun seanslarda `resultBytes` tavanı ile birlikte ayar olarak ortama taşınabilir (`MCP_CACHE_TTL_MS` önerisi).
8. **`loadList` migrasyonu:** bozuk kaydı boş diziye düşürmek veri kaybını **gizleyebilir**; A1 ile birlikte kullanıcı uyarılıyor ama kalıcı çözüm "bozuk yedeği `borsam.corrupt.*` anahtarına kopyalayıp sonraki sürümde sormak" olabilir (bir sonraki tur işi).

## 6. Yayın notu

Bu tur **davranış onarımı** içerdiğinden, bir sonraki APK/Worker yayınında kimlik birlikte yükseltilmeli (`src/lib/version.js` + `borsam/src/version.js` + iki `package.json` + `CHANGELOG`, kural: `SURUM-DAGITIMI.md` §1) ve `test/doc-identity.test.mjs` yeni değere çekilmeli. Dağıtım kuralı gereği çıktı **hem GitHub Releases hem Google Drive**; imza kimliği değişmez.

## 7. Commit'ler

```
2159559 guard: bütçe kayan pencereye, iddia sınıfları, önbellek tavanı, veri dürüstlüğü (W1-W4, W7, W11, W12)
433d0ad guard: REST/MCP girişi — batch tavanı, TV uçları guard altında, hata zarfı sabit kodlar (W5, W6, W10)
c7bb707 alert: alarm kuralları paylaşılı tek kaynağa, relay soket sahipliği düzeltmesi (W8, W9)
3f636a6 storage: depolama hataları kullanıcıya görünür, bozuk kayıtlar TypeError üretmez (A1, A2)
4eb3f47 docs: sürüm kimliği ve araç yüzeyi senkronu, bayatlama bekçisi (W-doc)
```
Toplam: 27 dosya, ~+2700 / −180.

## 8. Çizim kaybı şikâyeti (kullanıcı bildirimi → A3)

**Bildirim:** “Grafiklerin kaydedilmesinde sorun var; en son bıraktığım grafik ancak uygulamayı kapatınca kayıtlı. Anlık olmalı, zor olacaksa belirli aralıklarla olsun.”

**Doğrulanan kök nedenler (kod kanıtı, `borsam/src/main.js`):**
1. `keep()` üç bekçiden birine takılırsa **sessizce çıkıyordu** ve olay bir daha işlenmiyordu:
   `drawingPersistenceDepth > 0` (transaction/önizleme), `assetId() !== currentChartAsset`
   (sembol değişim penceresi), `loadedScope !== storeKey()` (TF değişti, çizim kümesi henüz
   yüklenmedi). Bu pencerelerde çizilen nesneler ekranda kalır, diske hiç yazılmaz.
2. Kapanış/gizlenme akışı yoktu: `pagehide` / `visibilitychange` / Capacitor `pause` için
   hiçbir flush yok. Android uygulamayı recents'ten öldürdüğünde bekleyen iş kaybolur.
3. Periyodik yedek yazım yoktu — tek güvence Vela olaylarıydı.
4. Kota dolması hâlinde yazım zaten sessizce düşüyordu (A1).

**Yapılan:** `borsam/src/autosave.js` (saf politika, enjekte saat/timer) + main.js bağlantısı:
yazılamayan kayıt **kirli** sayılır ve 500 ms debounce / 3 sn maxWait / 15 sn interval ile
yeniden denenir; sayfa gizlenirken ve kapanırken anında flush; transaction commit `settle()`
ile çifte yazma engellenir; `#save-state` rozeti kullanıcıya **kaydedildi / kaydediliyor… /
kaydedilemedi** durumunu gösterir (renk + metin, `aria-live`, reduced-motion).

**Kalan dürüst sınır:** bu, “olay anında yazma + garantili yeniden deneme” modelidir;
tarayıcı/WebView **aniden** öldürülürse en fazla debounce penceresi (≤500 ms, engel
hâlinde ≤3 sn) kadar son değişiklik kaybedilebilir. Sıfır pencere için diske yazımın
senkron olması gerekir ki bu, çizim başına maliyeti artırır; mevcut model bunu kabul
edilebilir bir denge olarak seçer. İstenirse bir sonraki adım: **çizimlerin bulut
yedeklerine alınması** (`draw.*` → `user-state` blob, kapsam bazlı, kota farkındalıklı)
— bu, cihaz değişimi/veri silme kayıplarını da kapatır ve tek başına en yüksek değerli
eklemdir. Onay verirsen ayrı iş olarak yaparım.

## 9. APK yayını denetimi (build 23, imzalı release)

Kullanıcı isteği: “APK'yı hazırla” → onay: **push + imzalı release, build 23**, imza kimliği
kurulu sürümle **aynı** kalmalı; çıktı GitHub + Drive çift kaydı kuralına göre.

### 9.1 Bu çalışma ortamında yapılamayanlar (kanıtlanmış, tahmin değil)
- **Derleme burada mümkün değil:** `java`, `gradle`, Android SDK, `aapt/aapt2/zipalign/apksigner`
  yok; `ANDROID_HOME`/`ANDROID_SDK_ROOT` tanımsız. Ağ izin listesi `dl.google.com`'u
  içermediği için SDK da kurulamaz → tek gerçek yol **GitHub Actions**.
- **APK dosyası bu sandbox'a indirilemiyor:** artifact deposu
  `*.blob.core.windows.net`, release asset CDN'i `objects.githubusercontent.com /
  release-assets.githubusercontent.com` — ikisi de izin listesi dışında (`gh run download`
  EOF veriyor; `github.com` ve `api.github.com` erişilebilir). Sonuç: `scripts/yayinla.sh`
  APK'sız koştu ve **doğru davranarak** uyardı; zip'ler üretildi, APK + sağlama toplamları
  GitHub Release'te duruyor.
- **`workflow_dispatch` kapalı:** token'da Actions write yok →
  `POST /actions/workflows/469309931/dispatches` **HTTP 403**. `android-apk.yml`'i
  `release: published` ile de tetiklemek yetmedi: GitHub bu olayda iş akışını
  **varsayılan daldan** (`main`) okur ve akış bu dal'da.

### 9.2 Kurulan çözüm
`.github/workflows/apk-release.yml`: `v*` **etiketi** push'unda koşar (etiket, iş akışını
etiketin gösterdiği commit'ten okur → bu dal'dan tekrarlanabilir yayın). `versionCode`
elle girilmez, `src/lib/version.js → APP_BUILD`'ten okunur (tek kaynak kuralıyla uyumlu).
Adımlar: SDK kur → `npm ci && npm run build && npx cap sync android` → repodaki
`borsam/imza` ile `assembleRelease` → **imza kimliğini doğrula** → artifact → Release asset
(`borsam-v23.apk` + `borsam-v23.apk.sha256md5.txt`).

### 9.3 Bulunan ve onarılan gerçek hata (kendi kapım)
İlk koşuda derleme **başarılı**, doğrulama adımı **hatalıydı**: `apksigner --print-certs`
etiket ve **biçim** olarak build-tools sürümüne göre değişiyor (35+:
`certificate SHA-256 digest:`, **küçük harf, iki noktasız**). `grep 'SHA-256 digest'` +
`sed 's/.*: //'` kalıbım parmak izini boş döndürdü ve `EXPECT` ile kıyas **yanlışlıkla
kırmızıya** düştü — yani kapı, doğru anahtarla imzalanmış bir APK'yı reddedip artifact
adımını atlıyordu (yanlış negatif). Bu, “güvenlik kontrolü” kılığındaki en tehlikeli hata
sınıfıdır: gerçeği değil kalıbı doğrular.

Onarım: `borsam/tools/apk_imza_dogrula.py` — APK İmzalama Bloğu'nu (v2/v3/v3.1) kendi
çözümleyen, bağımlılıksız (stdlib) araç; parmak izini her zaman `AA:BB:…` biçiminde yazar,
`--beklenen` girdisini biçimden bağımsız normalize eder (küçük harf / iki noktasız kabul),
imza bloğu yoksa **sessiz geçmez** (exit 1). CI bu aracı çağırır.

Regresyon testi `borsam/test/apk-signing-tool.test.mjs` (7): sahte imza bloğuyle v2 okuma,
v2+v3 tek parmak izi, **uyuşmazlıkta kırmızı kapı**, imzasız dosyada hata, biçim toleransı,
ve depo gerçeği: `borsam/imza/borsam.jks` sertifikası README'deki kalıcı kimlikle birebir +
belgelerde aynı parmak izi yazıyor.

### 9.4 Doğrulanan imza gerçekleri
- Depodaki `borsam/imza/borsam.jks` sertifikası: `DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7`,
  `CN=Borsam, O=Borsam, C=TR`, 2026-12-26 → 2054-05-13.
- **Drive'daki en yeni APK** (`Borsam-v7.7.0-build21-full.apk`, 29 Aralık) v2 **ve** v3
  bloklarında **aynı** parmak izini taşıyor → build 23 aynı anahtarla imzalandığı için
  **kaldır/kur gerekmez**, kurulu sürümün üstüne güncellenir.
- **Uyarı (bulgu):** Drive'daki `borsam-imza.zip` (23 Aralık) **eski** anahtarı
  (`3D:E1:BF:A1:…:88:F0`, build ≤17) ve onun parolasını içeriyor; kalıcı kimlik **değil**.
  “Son görülen imza” sorusunun yanıtı buydu: yedek dosyası yanıltıcı, gerçek ölçüt kurulu
  APK'nın imza bloğu. Eski yedek tarihsel kayıt olarak bırakıldı (silinmedi); güncel
  yedekleme gerektiğinde **yeni dosya olarak** eklenmeli, eskisi üzerine yazılmamalı.
- Build 23 imzalı APK: koşu `53163785822` (15 adımın tamamı **yeşil**, imza kapısı dâhil) ·
  GitHub Release `v7.9.1` asset `borsam-v23.apk` · **5.589.468 bayt** ·
  sha256 `c8cccd73c5c56040edda0758b8b59c682c54a6dfdb451e021961755ba5172814` · md5 `0b315dbb69a8285b1cc3bc3ad98b8dc5` · sidecar asset `borsam-v23.apk.sha256md5.txt`.
  Repodaki kurulu-önceki `dagitim/v7.9.0/borsam-v22.apk` (6.195.001 bayt) de aynı
  sertifikayı taşıyor → güncelleme yolu güvenli (doğrulandı).

### 9.5 Kalan dürüst sınır
- APK'nın **kendisi** bu oturumda doğrulanamadı: imza bloğu CI adımı + `borsam/tools/apk_imza_dogrula.py`
  yeşil, fakat dosya bytes'ı sandbox'a alınamadığı için `versionCode 23` ve manifest burada
  okunamadı; `borsam-v23.apk` cihaza kurulmadan "çalışıyor" sayılmamalı.
- **Telefon doğrulaması bu oturumda yapılamadı** (cihaz/adb yok): kurulum, `versionCode 23`
  kabulü, güncelleme üstüne kurulum ve A3 rozet davranışı cihazda teyit bekliyor.
- Drive'a APK yüklemesi, APK bytes'ı workspace'e gelmeden yapılamaz; kaynak + worker zip'leri
  yüklendi (`borsam-v7.9.1-kaynak.zip`, `borsam-worker-7.9.1.zip`), APK için indirme
  bağlantısı + sağlama toplamları Drive'da bir metin dosyası olarak duruyor.
### 9.6 Kendi düzeltmemde bulunan ikinci kusur (CHANGELOG build kimliği)
Yayın kayıtlarını doğrularken **tabandan gelen** bir veri bozulması ortaya çıktı:
`src/lib/version.js → CHANGELOG` içindeki 11 girişten 10'u `build: APP_BUILD`
kullanıyordu — yani uygulamanın kendi sürüm geçmişi, geçmişteki her sürümü
**şu anki build** olarak gösteriyordu (7.4.0 "build 23" görünüyordu; gerçek 12).
Benim `d262206` bump'ım bu satırlara dokunmadı ama yeni girişle aynı kalıbı
tekrarladı ve hatayı görünür kıldı.

Onarım (kanıta bağlı, `git log`/GitHub Release/Drive dosya adlarıyla):
`7.9.1→23 · 7.9.0→22 · 7.7.0→21 · 7.6.1→17 · 7.6.0→16 · 7.5.1→14 · 7.5.0→13 ·
7.4.0→12 · 7.3.0→11 (çıkarsama, not düşüldü) · 7.2.0→10 · 7.1.0→9`.
Yalnızca en yeni giriş `APP_BUILD` (tek kaynak) kullanır.

Kalıcı kapı (`test/doc-identity.test.mjs`, 2 yeni test):
1) geçmiş girişlerden hiçbiri `APP_BUILD` olamaz ve build numaraları **kesin azalan** olmalı,
2) bilinen yayın kayıtlarıyla birebir eşleşmeli (7.9.0=22, 7.6.1=17, 7.5.1=14, 7.5.0=13,
   7.4.0=12, 7.2.0=10, 7.1.0=9). Böylece bir sonraki bump geçmişi tekrar mevcut build'e
   kilitleyemez.

Bu onarım **yayımlanmış APK'nın içindeydi** (Release asset'i changelog'u taşıyor) →
`v7.9.1` etiketi düzeltme commit'ine taşındı, imzalı derleme yeniden koştu (koşu
`53164735063`, 15 adım yeşil) ve Release asset'i `--clobber` ile güncellendi.
Aynı `versionCode 23`, aynı imza anahtarı; bayt farklılığı yalnız changelog verisinden:

- güncel asset: `borsam-v23.apk` · 5.589.468 bayt
- sha256 `c8cccd73c5c56040edda0758b8b59c682c54a6dfdb451e021961755ba5172814`
- md5 `0b315dbb69a8285b1cc3bc3ad98b8dc5`
- ilk (bayat) yayının toplamları `07d7ff41…`/`06b970d2…` idi; belgelerde güncel değerler var.
