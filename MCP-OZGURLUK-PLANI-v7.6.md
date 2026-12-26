# MCP Özgürlük Planı — v7.6 (tek sürüm, hepsi bir arada)

> 26.12.2026 tartışmasının çıktısı. Kararlar kullanıcıdan, `run_pine` izni konusu
> "sen seç" devriyle asistandan. Bu plan onaylanınca tek seferde uygulanacak:
> uygulama + Worker birlikte v7.6.0 olarak çıkar.

## 0. Kilitli kararlar

| # | Karar | Değer | Kaynak |
|---|-------|-------|--------|
| 1 | Replay süresi | Sınır yok; ajan kendisi durdurur. Güvenlik timeout yerine **şeffaflık**: `get_chart_state` replay durumunu daim gösterir, oturum özeti (digest) replay açıksa uyarır. Sembol değişimi Vela davranışıyla replay'i kendiliğinden bitirir. | Kullanıcı özel cevabı |
| 2 | `run_pine` izni (asistana bırakıldı) | **Grafik & Alarm sınıfı + tek koşum kilidi.** Gerekçe: asıl kilit Worker'da (READONLY_TOKEN tüm telefon araçlarını kapatır); telefon güçlü ama PineWorker tek işçili — 30 sn timeout'lı koşumlar kuyruğa girerse köprü kilitlenir. Kilit şeffaf: koşum bitince (hata dahil) düşer, ajan hatayı alıp düzeltip yeniden koşabilir. Ajan script tavanı: 25 (pasif depo). | Asistan seçimi (kullanıcı devri) |
| 3 | Pine doğrulama | **İkisi birden**: koşum çıktısı (plots/vars/trades) + `capture:true` varsayılanıyla otomatik görüntü teyidi. | Kullanıcı seçimi |
| 4 | İndikatör testi yöntemleri | **Üçü birden, kılavuzda net anlatımla**: (a) Pine strateji backtest'i, (b) replay ile adım adım izleme, (c) bulut sinyal testi. | Kullanıcı özel cevabı |
| 5 | Veri derinliği | **Derin + aralıklı**: `from/to` penceresi + limit tavanı günlük TF'lerde 2500 (~10 yıl); saatlikte Yahoo sınırlarına kadar (60dk: 729 gün; 15/30dk: 59 gün). | Kullanıcı seçimi |
| 6 | Kalıcılık | Ajan öğeleri **kalıcı + "Ajan" rozeti** (uygulama içinde görünür) + **tek tıkla toplu temizleme**; açılışta **kendiliğinden açılmaz**, tıklayınca (veya ajan oturumda) aktifleşir. | Kullanıcı seçimi + özel cevabı |

### Korunan desenler (yeni kural yok)

- **Güven protokolü değişmiyor**: ajan sayıyı uyduramaz; her araç `evidence.scope` +
  `citation` taşır; çizim dürüstlüğü (`render.status`) aynen geçerli.
- **Koruma**: ajan yalnız **kendi eklediği** indikatör/Pine'lara dokunabilir
  (kaldır/gizle/girdi değiştir). Kullanıcının indikatör ve scriptleri salt okunur görünür.
- **Şeffaflık toast'ı**: değiştirici araçlar telefonda bildirim üretir (mevcut desen);
  `manage_replay` (start/stop), `run_pine`, `manage_indicators` bu listeye eklenir.
- **Bütçe/dedupe/loop-guard**: yeni araçlar mevcut zarftan geçer; maliyetler §8'de.

---

## 1. WP — Göz: `get_chart_state` + `set_viewport` + capture seçenekleri

**Sorun:** ajan grafikte ne olduğunu bilmiyor (görünür aralık, aktif indikatörler,
replay durumu). `capture_chart_image` parametresiz tam boy tek kare.

| Araç | İmza | Davranış |
|------|------|----------|
| `get_chart_state` | `{}` | sembol/TF, bar sayısı, görünür aralık (bar indeksi + zaman, capture'daki mevcut hesap yeniden kullanılır), son bar (time/close), **replay durumu** (aktif mi, imleç zamanı + bar indeksi, sınırlar), **indikatör listesi** (id, başlık, native tip, kaynak: `agent`/`user`, görünürlük, girdiler), Pine scriptleri (id, başlık, kaynak), ajan çizim katmanları. |
| `set_viewport` | `{lastN} \| {fromBar,toBar} \| {fromTime,toTime} \| {preset}` | `chart.setVisibleRange({from,to})` (zamanlar telefondaki barlardan) veya `setVisibleRangePreset`. Dönen: uygulanmış görünür aralık. |
| `capture_chart_image` | `{size?: 'thumb'\|'full', applyViewport?: {...}}` genişletilir | `thumb` = maxWidth 720 (mevcut `compressCanvasToJpeg` altyapısı hazır). `applyViewport` verilirse önce `set_viewport` uygulanıp görüntü öyle çekilir — ajanın "şu aralığı göster ve çek" tek çağrısı. Varsayılanlar geriye dönük uyumlu. |

- **Dosyalar:** `borsam/src/main.js` (handler'lar + görünür aralık hesabı ortak fonksiyona çekilir),
  `borsam/src/vision.js` (`captureChartJpeg` size opt), `borsam/src/mcp-bridge.js`
  (izin kümeleri: `get_chart_state` → READONLY_METHODS, `set_viewport` → CHART_ALERT),
  `src/mcp.js` (araç tanımları + dispatch).
- **Test:** worker unit (dispatch + thumb doğrulama), app statik sözleşme testleri güncellenir.

## 2. WP — Replay: `manage_replay`

| Aksiyon | Vela karşılığı |
|---------|----------------|
| `start {fromBar \| fromTime}` | `chart.replay.start({from})` — bar indeksi telefondaki bar zamanına çevrilir; `beforeHistory`/clamp varsayılanları |
| `step {count}` | `chart.replay.step()` × count; dönen: yeni imleç (bar indeksi + zaman) |
| `play {intervalMs}` / `pause` | `play/pause` |
| `stop` | `chart.replay.stop()` — tam geçmiş + canlı akış geri gelir |
| `state` | `chart.replay.state` + `bounds` (ayrıca `get_chart_state` içinde daim) |

- **Notlar:** Replay'de çizim araçları **tam seriyi** kullanmaya devam eder (çizimler
  zamana çıpalı; replay görüntüsünde zamanları gelince görünürler). Capture ve
  `get_chart_state` replay dilimini yansıtır (görünür aralık hesabı mevcut kod zaten
  `getVisibleRange` okuyor). İndikatörler replay barlarını canlı gibi görür — geçmiş
  davranış birebir izlenebilir.
- **Dosyalar:** `main.js` handler, `mcp-bridge.js` (CHART_ALERT + toast etiketi), `src/mcp.js`.
- **Test:** worker dispatch; app handler birim (mock chart üzerinde start/step/stop sırası).

## 3. WP — İndikatör kontrolü: `manage_indicators`

| Aksiyon | Davranış |
|---------|----------|
| `list` | Katalog (`availableNativeIndicators`: tip, başlık, destekleniyor mu, açık mı, çoklu örnek mi) + açık örnekler (id, tip, başlık, kaynak, girdiler) |
| `add {type, inputs?}` | `addNativeIndicator` (telefon güçlü; mevcut UI yolu `perform('indicator')` ile aynı); kaynak `agent` olarak kaydedilir, kalıcı pasif depo (§6) güncellenir |
| `remove {id \| type}` | **Yalnızca kaynak=`agent` olanlara**; kullanıcınınkine istek hatayla döner |
| `set_visible {id, visible}` / `set_inputs {id, inputs}` | Yalnızca agent kaynaklı handle'lara (`setVisible/setInputs`) |

- **Sayı değerleri sınırı (dürüst):** native indikatörlerin sayısal çıktısını motor
  vermez; ajan değeri isterse §5'teki `get_indicator_series`'e yönlendirilir
  (araç yanıtı bunu `guidance` olarak söyler).
- **Dosyalar:** `main.js`, `mcp-bridge.js` (CHART_ALERT), `src/mcp.js`, `agent.js` maliyetleri.
- **Test:** worker dispatch + izin; app kaynak takibi birimi (mock handles).

## 4. WP — Pine: `run_pine` + `get_pine_output`

**Motor kanıtı:** `chart.runScript(code,{language:'pine'})` → `{ok, run, error}`.
`run`: `title`, `kind` (indicator|strategy), `plots` (son bar değerleri),
`vars` (kodun kendi değişken isimleriyle değerler!), `warnings`, `strategy` durumu,
`trades()` (strateji: giriş/çıkış/PnL), `series(key)` (plot serisinin tamamı).
Başarısız koşumda motor scripti kendiliğinden söker; hata + bağlam (`context`) döner.

| Araç | Davranış |
|------|----------|
| `run_pine {code, capture?=true, seriesKeys?[]}` | Tek koşum kilidi altında `runScript` (30 sn timeout mevcut desen). Başarı: `{ok, id, title, kind, plots, vars, warnings, strategySummary?}` + istenirse her `seriesKeys` için son N değer özeti. Strateji ise `trades()` özeti: işlem sayısı, win/loss, net PnL, **profit factor** (hesaplanır), en iyi/kötü işlem. `capture:true` ise görüntü de eklenir. Hata: `{ok:false, error, code:'pine_failed', guidance:'kodu düzeltip tekrar çağırın'}` — ajan döngüsü loop-guard ile korunur. Başarılı script `source:'agent'` ile kaydedilir + pasif depoya (§6) yazılır. |
| `get_pine_output {id, seriesKey?, tail?}` | Kayıtlı son `run` üzerinden `series()` / `trades()` / handle `context()` anlık görüntüsü. |

- **Dosyalar:** `main.js` (yeni `runAgentPine`, mevcut `addPine` aynen kalır — kullanıcı
  akışı değişmez), `mcp-bridge.js` (CHART_ALERT; `get_pine_output` READONLY — salt okuma),
  `src/mcp.js`, `agent.js` (maliyetler: `run_pine` phone×6, `get_pine_output` phone×2).
- **Risk notu:** `vars/plots` doluluğu PineWorker (pinets) motoruna bağlı; boş dönen
  motor durumunda araç dürüstçe `outputsAvailable:false` + capture'a yönlendirme döner.
  Cihazda doğrulanacaklar listesinde (§9).

## 5. WP — Bulut: derin veri + `asOf` + üç yeni araç

### 5a. Derin/aralıklı mum + geçmişte analiz

- `getBars(query, tf, limit, {fromMs, toMs})`: pencere modu. Limit tavanları TF'ye göre:
  D/W/M **2500**, 60/120/240 Yahoo span'i (729 gün) içinde tavan 2500'e kadar,
  5/15/30 span içinde (59 gün). Cache anahtarına pencere girer.
- `get_candles {from?, to?}`: ISO tarih veya ms; pencere dışı istek `invalid_value` ile reddedilir.
- Analiz araçlarına **`asOfBar` / `asOfTime`**: seri kesilir, motor **kesilmiş seride**
  çalışır (look-ahead yok). Yanıt `evidence.asOf` ile kesim noktasını söyler;
  citation `asOf` kesilmiş son barın kapanışıdır. `asOf` yoksa davranış birebir mevcut
  (220 bar). Uygulanacağı araçlar: `get_full_analysis`, `get_scorecard`,
  `get_support_resistance`, `get_structure`, `get_fvg`, `get_order_blocks`,
  `get_patterns`, `get_fibonacci`, `get_trendlines` (TF_TOOLS kümesi).
- **Dosyalar:** `src/market.js`, `src/mcp.js` (şema + kesme yardımcıları).

### 5b. Yeni bulut araçları

| Araç | İçerik |
|------|--------|
| `test_signal {symbol, timeframe, rule, horizonBars?=10, direction?='long', limit?}` | **Yöntem (c).** `rule`: hazır şablon (`ema_cross_up`, `rsi_oversold_bounce`, `rsi_overbought_fade`, `macd_cross_up`, `bb_breakout_up`, `bb_breakdown`, `close_above_ema200`…) **veya** güvenli ifade dili: karşılaştırma + `cross(a,b)`/`crossDown` + `AND/OR/NOT` + parantez, değişkenler: `close, ema20/50/200, rsi14, macd, macdSignal, macdHist, bbUpper/bbLower/bbMid, atr14, volume` (eval yok; `src/lib/signal.js` parserı). Çıktı: tetik sayısı, **win%**, ortalama/medyan ileri getiri %, profit factor, en iyi/kötü, ortalama **MFE/MAE %** (ufuk içinde), son tetikler (tarih + kural bağlamı, en fazla 20). |
| `get_indicator_series {symbol, timeframe, indicators:['rsi14','ema50',…], tail?=50}` | Native indikatörlerin sayı karşılığı (WP-3 sınırı buradan kapanır): her seri için son `tail` değer + son değer + divergence özeti (fiyat vs indikatör tepe/dip uyumsuzluğu var mı — mevcut `facts` desenine uygun hafif hesap). |
| `measure {symbol, timeframe, from:{bar\|time, price?}, to:{…}}` | İki nokta arası: **% değişim**, bar sayısı, yön, **ATR katı** (from barındaki atr14), bar başına ortalama %. Fiyat verilmezse o barın kapanışı. Telefonda çizim karşılığı: sketch `measure` türü (§7). |
| `get_confluence {symbol, timeframes?=['D','60','15']}` | **B fikri.** TF'ler arası bölge kesişimleri: çakışan fiyat aralıkları kümelenir; her kümede hangi TF'den hangi `zoneId` (TF önekli, S6 sonrası hazır), taraf (destek/direnç), güç. Artı skor yönü uyumu (TF'ler aynı yönde mi). Hesap bulutta; yorum ajanda — tarif değil hesaplayıcı. |

- **Yeni seri fonksiyonları** (`rsiSeries`, `macdSeries`, `bollingerSeries`, `atrSeries`):
  `src/lib/analysis.js` **ve** `borsam/src/analysis.js`'e **birebir aynı** eklenir —
  tek motor eşitliği testi (`engine-parity`) bunu kilitler.
- **Dosyalar:** `src/lib/signal.js` (yeni, yalnız Worker), `src/lib/analysis.js`,
  `borsam/src/analysis.js`, `src/market.js`, `src/mcp.js`, `src/lib/agent.js` (maliyetler).
- **Testler:** parser unit (ifade ağacı, hata durumları), sinyal istatistiği sentetik
  seride, asOf kesme (gelecek bar sızıntı yapmadığını kanıtlayan test), measure,
  confluence kümeleme, parity.

## 6. WP — Kalıcılık + "Ajan" rozeti (UI)

- **Depolar:** mevcut `pine` (kullanıcı AI scriptleri, açılışta otomatik koşma davranışı
  aynen) korunur. Yeni: `agentPine` (ajan kodları + başlık + hash) ve `agentIndicators`
  (native tip + girdiler). Kaynak takibi oturumda handle id → registry ile.
- **Açılışta pasiflik:** ajan Pine'ları açılışta **koşulmaz**. Ajan native indikatörleri
  workspace kalıcılığı geri yükleyebilir → grafik hazır olunca açılış süpürmesi:
  registry ile eşleşen agent native örnekleri kaldırılır (pasife çekilir), liste UI'da kalır.
  *(Cihaz kontrolü gereken nokta — §9.)*
- **UI:** İndikatörler sayfasına "Ajanın Ekledikleri" bölümü (varsa): her öğe
  `Ajan` rozetiyle; butonlar: **Çalıştır/Gizle**, **Kaldır**; bölüm altında
  **"Ajan öğelerini toplu temizle"**. Kullanıcı öğeleri değişmez.
- **Dosyalar:** `borsam/src/main.js` (`showIndicators` genişletme — statik test
  sözleşmelerine dikkat, ilgili testler birlikte güncellenir), `borsam/src/mcp-bridge.js` temizlik metodu.

## 7. WP — Sketch'e `measure` + aralık vurgulama

- `draw_custom_sketch`'e iki tür: `measure` (iki nokta; telefonda etiket otomatik:
  `%x.x · N bar · Kx ATR`) ve `highlight` (fromBar/toBar aralığı yarı saydam arka plan
  kutusu — mevcut `zone` desenine dayanır). Worker doğrulaması `validateSketch`'e
  ayna kuralla eklenir (future-bar kuralı aynen geçerli).
- **Dosyalar:** `borsam/src/draw.js`, `src/mcp.js`.

## 8. Sözleşme, kılavuz, sürüm

- `src/lib/agent.js`: `TOOL_CONTRACT`'a 10 yeni araç (maliyetler: telefon grubundakiler
  phone kovası; `test_signal` read×4; `get_confluence` read×6; `run_pine` phone×6).
  `CONTRACT_VERSION` → `2026-12-26.a4`. Araç sayısı 29 → **39**.
- `src/guide.js`: `/guide`, `/llms.txt`, `/llms-full.txt`, `/skill.md` güncellenir.
  **Üç test yöntemi ayrı başlıkla, örnek çağrılarla net anlatılır** (kullanıcı şartı):
  (a) Pine strateji backtest'i, (b) replay adım adım, (c) bulut sinyal testi +
  `asOf` ile geçmişte analiz. Replay etiketi ve "ajan yalnız kendininkine dokunur" kuralı yazılır.
- Sürüm: **7.6.0 / derleme 15** — `src/lib/version.js`, `borsam/src/version.js`,
  iki `package.json`, CHANGELOG (Worker + app README). Bekleyen 7.5.1→bump borcu bu sürümle kapanır.

## 9. Uygulama sırası ve doğrulama

1. **Bulut çekirdek:** seri fonksiyonları (çift kopya) → `signal.js` → `getBars` pencere →
   `asOf` kesme → 4 bulut aracı. (Testler yeşil olmadan ilerlenmez.)
2. **Telefon araçları:** `get_chart_state`/`set_viewport` → `manage_replay` →
   `manage_indicators` → `run_pine`/`get_pine_output` → sketch türleri.
3. **UI kalıcılığı:** depolar, açılış süpürmesi, rozetli liste + toplu temizlik.
4. **Kılavuz/sözleşme/sürüm.**
5. **Tam doğrulama:** kök testler + uygulama testleri + Vite build + parity + statik sözleşmeler.

**Cihazda doğrulanacaklar (bu ortamda yapılamaz, APK testinde bakılacaklar):**
- `runScript` çıktısında pinets motorunun `vars/plots` doluluğu.
- Açılış süpürmesinin workspace'ten geri yüklenen agent indikatörlerini gerçekten pasife çekmesi.
- Replay sırasında capture'ın yalnız açılmış dilimi göstermesi.
- `setVisibleRange`'in replay imlecinden ilerisini göstermeye zorlanıp zorlanamayacağı (gösterirse state bunu dürüstçe bildirir).

**Bilinen sınırlar (dürüstlük):** native indikatör sayı değerleri motorda yok (bulut serisi
ikame eder) · 15/30dk'da Yahoo 59 gün sınırı · Pine ağır scriptleri tek koşum kilidiyle seri çalışır.
