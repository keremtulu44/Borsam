# Borsam — Genel Tarama, Sorunlar ve Yön Fikirleri (26.12.2026)

> Amaç: MCP tarafını **grafik çizimi + ayrıntı** merkezi yapmak, normal API'yi
> **uygulama içinde daha kapsamlı, düzenli ve özel ekranları besleyen** sistem hâline getirmek.
> Bu dosya bir uygulama planı değil; önce fikir alışverişi için tarama raporudur.
> Kod değişikliği bu turda yapılmadı — yön sorularının cevaplarına göre ilerlenecek.

## 1. Mevcut mimari (kısa harita)

| Katman | Dosyalar | Rol |
|---|---|---|
| Worker giriş + REST | `src/index.js` | `/mcp`, `/api/*` (7 uç), `/ws/phone`, `/health`, `/contract.json`, `/skill.md` |
| MCP motoru | `src/mcp.js` (1758 satır) | 29 araç: bulut analiz/tarama + telefon çizim/görüntü/takip/alarm |
| Ajan sözleşmesi | `src/lib/agent.js` | Bütçe, dedupe, döngü koruması, claim/citation, güven protokolü S1–S7 |
| Veri + tarama | `src/market.js` | Yahoo (± gram türetme), 45sn cache, BIST30/50 tarama |
| Telefon köprüsü | `src/relay-do.js` | SQLite Durable Object, WebSocket Hibernation, bekleyen RPC |
| Uygulama | `borsam/src/main.js` (2618), `draw.js` (2077), `ai.js`, `orchestrator.js` | Vela grafik, 4 görünüm: home / markets / ai / chart |

Doğrulama: Worker testleri **88/88 geçiyor**. Uygulama testleri temiz ortamda
11 dosya `@capacitor/core` import'u (`net.js`) yüzünden düşüyor (mantık hatası değil,
bağımlılık kurulu olmadan test edilemiyor) — bkz. Sorun #3.

## 2. Bulunan sorunlar (öncelik sırasıyla)

### P0 — Çizim vaadi hâlâ kırık (MCP'nin kalbi olduğu için ilk sırada)
- `SORUN-STOKU-v7.5.1.md`'deki 3 açık madde duruyor: `yapi` metinleri görünmüyor,
  sketch türleri (`level/line/arrow/note/path/channel/fib`) 0 px, viewport değişince
  çizimler yeni ölçeğe taşınmıyor. Sunucu artık dürüstçe `render.status: empty/partial`
  diyor ama **çizim düzelmeden yeni çizim özelliği eklemek yanlış yatırım**.

### P0 — İki ayrı "çizim beyni" var
- MCP ajanı `draw_custom_sketch`'i **bar/fiyat koordinatıyla** kullanıyor.
- Uygulama içi AI aynı işi `orchestrator.js`'te **nokta kimlikleriyle (P1, P2, SON)**
  yapıyor. İkisi de `draw.js`'e gidiyor ama sözleşmeleri farklı; biri diğerinin
  çizimini açıklayamıyor. Tek "nokta kataloğu" kavramında birleşmeli.

### P1 — REST API, MCP'nin gölgesi (sadece 7 uç)
- `/api/*`: status, search, quote, candles, analyze, scan, phone/command.
- MCP'deki 29 aracın karşılığı yok: scorecard, destek/direnç, yapı, FVG, order block,
  formasyon, fibonacci, trendline, data-health, session-digest, contract REST'te yok.
- `/api/scan` ve `/api/phone/command` **bütçe/dedupe/claim zarfını atlıyor**
  (doğrudan `scanBist`/`phoneCall`) — REST ve MCP aynı işi farklı güven kurallarıyla yapıyor.
- Toplu uç yok: takip listesindeki 20 hisse için 20 ayrı çağrı gerekiyor. `POST /api/batch`
  (watchlist analizi tek çağrıda) uygulama içi ekranlar için en büyük kazanç olurdu.

### P1 — Analiz motoru kopya, tek kaynak değil
- `src/lib/analysis.js` ↔ `borsam/src/analysis.js` ve scorecard kopyaları **birbirinden farklı**
  (diff doğrulandı). "Tek motor" ilkesi bozulma riski taşıyor: aynı hisseye telefonda ve
  bulutta farklı skor/zone çıkabilir. Çözüm: paylaşılan kaynak + aynı fixture ile karşılaştırma testi,
  ya da uygulama veriyi Worker REST'ten alıp kopyayı emekliye ayırma (bkz. API fikirleri A3).

### P1 — Ajan hâlâ grafiğe kör
- MCP'de indikatör kontrolü yok: ajan EMA/RSI/Bollinger ekleyemez, Pine çalıştıramaz,
  kalem (pen) durumunu, aktif indikatörleri, görünür aralığı (viewport) okuyamaz.
  `get_chart_state` diye bir araç yok — `get_phone_status` sadece sembol/TF/bar sayısı veriyor.
  "MCP = grafik ayrıntısı" hedefi için bu en büyük eksik.

### P2 — Ekran görüntüsü ajana pahalı
- `capture_chart_image` tam JPEG'i base64 (≤2.4 MB) olarak MCP bağlamına basıyor.
  Küçük thumbnail + kırpılmış grafik alanı + "tam boyutu istersem al" seçeneği yok.
  Ajan her karede binlerce token ödüyor.

### P2 — Oturum defteri isolate belleğinde
- Bilinen ve dokümante edilmiş sınır: `get_session_digest`, bütçe ve dedupe sayaçları
  Worker isolate'i değişince sıfırlanıyor. Relay DO zaten SQLite kullanıyor;
  defteri DO'ya taşımak bu dürüstlük açığını kapatır.

### P2 — Büyük dosyalar ve test kırılganlığı
- `main.js` 2618 satır (4 görünüm + AI orkestrasyon + köprü handler'ları tek dosyada),
  `draw.js` 2077 satır. Yeni ekran eklemek bu dosyada riskli.
- Testler `@capacitor/core` kurulu olmadan çalışmıyor (`net.js` üst seviye import).

### P3 — Küçük tutarsızlıklar
- `tools/list` her araçta aynı genel `outputSchema` veriyor; araç bazında şema yok
  (ör. `zones[]` şeması). `draw_custom_sketch.items` şeması `{type:"object"}` — gevşek.
- Tarama senkron: 50 sembol tek istekte; iş kuyruğu/job-id deseni yok.

## 3. MCP tarafı fikirleri — "çizim ve ayrıntı merkezi"

### M1. Analiz Sahnesi (Scene) — en yaratıcı/kaldıraçlı fikir
Ajan artık `draw_layer`'ı art arda çağırmak yerine **tek çağrıda bir sahne** kurar:

```
draw_scene { symbol, timeframe, template: "smc" | "desek" | "kalan" ...,
             preset: "clean" | "analyst" | "teaching" | "signal",
             fit: "viewport", include: ["zones","fvg","ob","plan"] }
→ { sceneId, rendered, failed, objects[], thumbnailHash, viewport, verify }
```

- Şablonlar hazır tarifler: **SMC** (FVG+OB+likidite), **Yapı Ustası** (YT/YD + trend + kanal),
  **Fib Planı** (fib + giriş/stop/hedef), **Formasyon Sınıfı** (öğretim modu: her nesnede
  açıklamalı etiket). Ajan "neyi çizeceğini" değil "hangi sahneyi kuracağını" seçer.
- Atomik: ya sahnenin tamamı çizilir ya `partial` raporu net olur; cooldown/bütçe tek çağrıya iner.
- Sahneye `sceneId` verilir → `delete_drawings({sceneId})`, "bu sahneyi güncelle" tekrar çizim yerine diff.

### M2. Düzeltilmiş ve viewport-farkında serbest çizim
- Önce P0 düzeltmesi: text/sketch nesnelerinin viewport dönüşümü, etiketlerin görünür alanda kalması.
- `fit:"viewport"` seçeneği: çizim, telefonun **görünür bar aralığına** kendini sığdırır.
- Pan/zoom'da çizimler kaymaz (nesneler bar/fiyat uzayında yaşar, pikselde değil) —
  mevcut `not_visible_in_viewport` hatasının kök çözümü.

### M3. Grafik kontrolü MCP'de (ajan artık grafiği yönetir)
- `get_chart_state`: sembol, TF, görünür aralık (ilk/son bar), aktif indikatörler, Pine scriptleri, kalem durumu.
- `manage_indicators`: EMA/SMA/RSI/Bollinger/Hacim ekle-kaldır (uygulamadaki `INDICATORS` kataloğu).
- `run_pine`: script enjekte et (uygulama içi AI'da var, MCP'de yok).
- `measure`: iki nokta arası % fark, bar sayısı, R katı (giriş→stop→hedef cetveli).
- `highlight_bars {from,to,reason}`: ajanın işaret ettiği aralığı vurgulaması.
- `set_viewport {fromBar,toBar}` / `fit_asset`: grafiği istenen aralığa yakınlaştırma.

### M4. İki yönlü çizim (ajan ↔ kullanıcı düeti)
- Kullanıcı çizimleri kilitlenebilir; ajan kilitli katmana dokunamaz (`lockedByUser`).
- `get_user_drawings`: kullanıcının elle çizdiklerini ajan okur ve yorumlar.
  Şu an ajan sadece kendi katmanlarını görüyor; düet yok.

### M5. Hafif görsel kanıt
- `capture_chart_image {size:"thumb"|"chart"|"full", crop:"chart"}`:
  thumb ≈ 320px (ajan kararı için yeterli), chart = sadece grafik alanı, full = mevcut davranış.
- Her yanıtta `frameHash` korunur; thumbnail de aynı kareden üretilirse "aynı kare" denetimi (S3) çalışmaya devam eder.

### M6. Senaryo çatalı ve ölçüm dili
- `scenario` türünün doğru çalışması: sağdaki boş alana boğa/ayı iki yol + olasılık gölgelemesi.
  Uygulama içi AI bunu zaten anlatıyor (nokta kimlikleriyle); MCP'de bar/fiyatla aynı sahneye girmesi.

## 4. Normal API tarafı fikirleri — uygulama içi düzenli sistem

Burada "normal API"den üç katman anlaşılabilir; hepsini listeleyip önceliği soracağım:

### A1. REST paritesi ve düzen (Worker `/api/*`)
- 29 MCP aracının tamamına REST karşılığı; tek zarf (`ok/data/meta/warnings`), tek hata taksonomisi.
- `POST /api/batch` (çoklu sembol quote/analiz), `/api/watchlist/analysis` (telefon watchlist'ini tek çağrıda analiz et).
- Tarama işi: `POST /api/scan/jobs` → jobId → `GET /api/scan/jobs/{id}` (uzun tarama timeout'ları biter).
- OpenAPI şemaları araç bazında gerçek alanlarla; `ETag`/Cache-Control ile uygulama içi önbellek.
- `/api/phone/command` raw passthrough yerine `runTool` üzerinden — bütçe/dedupe/claim her yoldan aynı.

### A2. Uygulama içi tipli istemci (`borsam/src/api.js`)
- `api.quote()`, `api.analysis()`, `api.scan()`, `api.health()` — zarf açma, hata eşleme,
  dedupe ve stale-while-revalidate tek yerde. Bugün `main.js`, `scanner.js`, `yahoo.js`, `ai.js`
  ayrı ayrı fetch/Yahoo konuşuyor; her ekran kendi tazelik mantığını kuruyor.

### A3. Tek kaynak kararı
- Uygulama veriyi doğrudan Yahoo'dan çekmeyi bırakıp Worker REST'i (`A1` sonrası) kullanır;
  `borsam/src/analysis.js` + `scorecard.js` kopyaları emekli olur, telefon yalnızca
  Yahoo engelliyse proxy rolüne döner (zaten öyle tasarlanmış). Avantaj: telefonda ve bulutta
  birebir aynı skor/zone. Maliyet: çevrimdışı kullanım zayıflar (saklı cache ile dengelenebilir).
- Alternatif: kopyalar kalır ama ortak fixture testiyle eşitlik kilitlenir.

### A4. Uygulama içi yeni/derin ekranlar (API besledikçe anlamlı)
- **Analiz Odası** (tek hisse derin sayfa): skor kırılımı grafiği, zon tablosu (temas, % uzaklık),
  MTF matrisi (15/60/D/W uyum), veri sağlığı rozeti, işlem planı, geçmiş mum sparkline'ları.
  Bugün bu parçalar AI sohbet kartları olarak (`renderMtfCard`, `renderScorecardCard`) dağınık yaşıyor;
  birinci sınıf ekrana çıkmak bunları kalıcı yapar.
- **Radar güçlendirme**: kayıtlı tarama preset'leri, tarama geçmişi, satırdan "Grafikte aç & çiz" köprüsü
  (tarama sonucu → `open_asset` + `draw_scene`), toplu watchlist özeti.
- **Alarm/İzleme merkezi**: fiyat alarmları + "zona dokununca alarm" + alarm geçmişi tek ekranda.
- **MTF Duvarı**: tek sembolün 15dk/60/D/W mini grafikleri ızgarada (MCP her birini ayrı yakalayabilir).

### A5. Paylaşılabilir rapor kartı
- Grafik + skor + seviyeler tek görsele bileştirilir (uygulama canvas'ı zaten ekran görüntüsü üretiyor),
  Android paylaşımıyla dışarı verilir. Ajan için de `capture` + özet paketi olarak döner — "kanıt paketi".

## 5. Önerilen sıralama (benim görüşüm)

1. **P0 çizim düzeltmeleri** (text/sketch/viewport) — her şeyin temeli, küçük ve ölçülebilir.
2. **M3 grafik durumu + M5 hafif capture** — ajanı körlükten kurtarır, ucuz kazanç.
3. **A1 REST paritesi + A2 tipli istemci** — uygulama içi her ekranın altyapısı.
4. **M1 Analiz Sahnesi** — yukarıdakiler sağlamken en büyük sıçrama.
5. **A4 Analiz Odası** — REST + istemci hazırken ekran; skor/MTF kartları buraya taşınır.
6. **Tek kaynak (A3)** kararı — en tartışmalı; kopya testiyle geçici kilitleme de olabilir.

## 6. Açık sorular

Yönü belirleyen 4 soruyu ayrıca soruyorum:
özellikle (1) öncelik sırası, (2) "normal API" ile kastın Worker REST mi, uygulama içi AI istemcisi mi,
ikisi mi, (3) MCP çizimde sahne/şablon mu serbest çizim mi kontrol araçları mı,
(4) uygulama içinde yeni ekran mı mevcut ekranları derinleştirme mi.


## 7. Yapılan düzeltmeler — v7.5.2 temizlik turu (26.12.2026)

Kullanıcının seçtiği öncelik: **önce ana problemler + temizlik**, fikirler sonra.
Bu turda kod değişti; aşağıdaki maddelerin hepsi testle kilitlidir.

1. **Test bağımsızlığı:** `borsam/src/net.js` ve `mcp-bridge.js` artık `@capacitor/core`'u
   statik import etmiyor (native köprü tembel/dynamic import). `@napi-rs/canvas` kurulu
   değilse görsel testler çökmek yerine `skip` raporluyor. Sonuç: bağımlılık kurulu olmadan
   `cd borsam && npm test` → **125 test, 112 geçti, 0 hata, 13 atladı**; kurulu → **123 geçti, 2 atladı**.
   Ayrıca sürüm sabitini bekleyen eski test (7.5.0 yazıyordu) dosya-eşitliği sınar hâle geldi.
2. **Tek motor eşitliği:** Telefonda eksik kalan Worker düzeltmeleri taşındı —
   ATR sınırlı bölge genişliği (`widthAtr`/`lowConfidenceZone`), TF önekli `zoneId`,
   `trendBand` + `facts.trendCizgisi.gecerli`, zengin `islemSenaryosu` (`yon`, `invalidation`),
   şeffaf skor kırılımı (`cap`, `capReason`, `scoreBreakdown`, `legacyProfile`).
   Artık iki kopya başlık yorumu dışında **birebir aynı dosya**; eşitlik
   `borsam/test/engine-parity.test.mjs` ile kilitli.
3. **Çizimde x ekseni / gelecek barlar (kullanıcı bildirimi):** Çizim son mumun ilerisine
   gidemiyordu çünkü (a) Worker `validateSketch` gelecek bar indeksini reddediyordu,
   (b) uygulama `normalizeSketch` aynı şekilde reddediyordu, (c) `clampFutureTime` görünür
   alan sağında boşluk yokken senaryo okunu geriye döndürüyordu. Düzeltme: son bardan ileriye
   serinin ~%25'i kadar (en az 15, en çok 120 bar) gelecek projeksiyonu kabul edilir ve medyan
   bar aralığıyla ekstrapole edilir; noktalar `future:true` işaretlenir; ötesi hâlâ
   `out_of_range` + `futureBarsMax` döner. Yeni testler: `borsam/test/future-bars.test.mjs` (5),
   `test/future-bars.test.mjs` (2). Kök testler **90/90**, Vite üretim derlemesi ✓.
4. **`main.js` bölme (1. dilim):** Saf DOM/depolama/biçimlendirme/ikon yardımcıları
   `borsam/src/ui-helpers.js`'e taşındı (ana dosya 2618 → 2574 satır, ana gövdeye dokunulmadı).
   Görünümlerin (home/markets/ai/chart) ayrılması sonraki dilimdir; buna durum (state) nesnesi
   çıkarmak gerekir ve tek başına yapılacak iş değildir.

Açık kalanlar (bu turda dokunulmadı): `yapi` metinlerinin **cihazda** görünmemesi (doğrulama
tuvalinde piksel olarak görünüyorlar; sorun Vela native metin yerleşiminde olabilir — cihaz testi
gerekir), çizim yaşam döngüsünün Worker isolate belleğinde olması, REST paritesi eksikleri.

## 8. Cevaplardan çıkan yön (fikir alışverişi için özet)

- **Normal API (uygulama içi):** Çizimden çok **ana bölümde hisse seçimi** verimliliğine odaklansın —
  arama, takip listesi, son kullanılanlar ve hazır listelerde hızlı seçim; uygulama içinden tek
  tipli istemci + Worker REST paritesi bunları beslesin. (Bkz. §4 A1/A2/A4'teki "hızlı seçim" çekirdeği.)
- **MCP:** Kullanıcı **kendi güçlü yapay zekâsıyla** iletişirken MCP'yi kullanıyor; amaç MCP'yi
  güçlü ajana **uygulamayı güzel kullandırtacak** bir grafik işletim sistemine dönüştürmek —
  az çağrı, yüksek seviyeli tarifler (sahne/şablon), grafik durumu/indikatör gözetimi,
  kendini doğrulayan sonuçlar. (Bkz. §3 M1–M6.)
- **Sıralama:** Önce bu temizlik tamamlandı. Sonraki faz önerisi: (1) MCP grafik durumu + hafif
  capture, (2) uygulama içi hızlı hisse seçimi için REST paritesi + tipli istemci,
  (3) MCP Analiz Sahnesi, (4) cihazda yapi-metni doğrulaması.


## 9. MCP — dış ajan perspektifi taraması (26.12.2026 tartışması)

Kullanıcı yönü: B fikri (kesişim/confluence) onaylandı; D fikri (çizim setleri) düştü;
hazır tarif/şablon yerine **ajanın kendisinin yönetmesi** tercih ediliyor.
Bu yüzden öneriler "sihirli makro" değil, ajanın birleştirebileceği ilkel + hesaplayıcı araçlar.

### Dışarıdan gelen bir MCP yapay zekâsı olsam eksiklerim

1. **Gözüm yok:** Grafiğin durumunu (görünür aralık, aktif indikatörler, Pine scriptleri,
   kalem/kilit) okuyamıyorum; sadece pahalı tam ekran görüntüsüyle tahmin ediyorum.
   → `get_chart_state`, hafif capture (thumb/chart/full), `set_viewport`.
2. **Elim yok (indikatör):** Uygulamada 14 Vela indikatörü + MA hazır seçimleri var ama MCP'de
   indikatör aracı hiç yok. → `manage_indicators` (add/remove/list, inputs ile).
   Buluttan da seri alamıyorum (RSI/EMA/MACD sadece anlık özet) → indikatör serisi + divergence özeti.
3. **Kendi aletimi yapamıyorum (Pine):** Uygulamanın `addPine` yolu hazır; ajan kendi özel
   indikatörünü yazıp çalıştıramıyor. → `run_pine` / `list_pine` / `remove_pine`
   (tam yetki + hata geri bildirimiyle; Pine çıktı değerleri okunamadığı için doğrulama capture ile).
4. **Çizimde mesafe/ölçü yok:** İki nokta arası %/bar/R ölçümü, aralığı vurgulama,
   kullanıcının elle çizdiklerini okuma yok. → `measure`, `highlight_bars`, `get_user_drawings`.
5. **Karşılaştırma ve toplu seçim zayıf:** 20 hisse için 20 çağrı; iki sembolün göreli gücü yok;
   tarama filtreleri sadece preset + RSI/hacim/skor. → batch analiz, `compare_assets`
   (hisse vs XU100 göreli güç), yapısal filtreler (zona uzaklık, EMA200 üstü, FVG/OB varlığı,
   formasyon, TF uyumu, ATR%).
6. **B onayı — kesişim hesaplayıcı:** `get_confluence(symbol, tfs)` TF'ler arası zone kesişimlerini
   ve skor bileşen uyumunu hesaplar; ajan yorumlar. Hazır tarif değil, hesaplayıcı.
7. **Verim:** 220 bar tam JSON bağlamı şişiriyor → kompakt/downsample mum seçeneği;
   uzun taramalarda job deseni; her yanıtta `suggestedNext` önerisi (şu an sadece çizimde var).
