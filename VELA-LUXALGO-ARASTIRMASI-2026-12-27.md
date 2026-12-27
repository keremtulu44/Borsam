# Borsam — Vela / LuxAlgo Kapsamlı Araştırması

**Tarih:** 27 Aralık 2026  
**Kapsam:** Açık kaynak Vela çekirdeği, Vela Workspace, çizim/indikatör/tema/veri katmanları, LuxAlgo Platform, Quant, MCP, mobil, alarm ve tarama davranışları; Borsam ile entegrasyon fırsatları.  
**Durum:** Araştırma ve ürün yönü notudur. Bu turda uygulama kodu, bağımlılık sürümü veya veri kaynağı değişikliği yapılmadı.

> **Önemli ayrım:** `@luxalgo/vela` npm çekirdeği ile `vela.luxalgo.com` hosted platformu aynı değildir. Quant, hosted alarmlar, LuxAlgo Library, bulut senkronu ve hosted MCP, npm çekirdeğini kurmakla otomatik gelmez. Bu raporda her özellik “çekirdek”, “hosted platform” veya “Pro/ticari” olarak ayrıştırıldı.

## 1. Yönetici özeti

1. **Vela’yı kaldırıp sıfırdan yazmak doğru öncelik değil.** Borsam zaten `VelaWorkspace`, özel `MarketProvider`’lar, Türkçe locale, PineWorkerEngine ve `chart.drawings` API’sini kullanıyor (`borsam/src/main.js`, `borsam/src/yahoo.js`). Vela’nın sağlayabildiği renderer, çizim modeli, workspace, plugin ve tema katmanları mevcut mimarinin üstüne eklenebilir.
2. **Asıl açık, grafik motoru değil; asistanın eylem kontrolü.** İstenen hedef, AI’nin serbestçe grafik değiştirmesi değil; hisse tarama/izleme/alarm/çizim önerisini önizleme ve kullanıcı onayıyla uygulamasıdır. Bu, Vela’nın çizim API’siyle uyumludur ama Quant’ın hosted davranışını otomatik olarak Borsam’a getirmez.
3. **Profesyonel UX için Vela’nın hazır katmanları güçlü bir referans.** Seçili çizim için hızlı stil çubuğu, tam ayarlar paneli, adlandırılmış stiller, nesne ağacı, çoklu seçim, zaman dilimi görünürlüğü, mobil çizim sayfası ve favorit/araç grupları incelendi. Bunların bir kısmı çekirdek/workspace’te, bir kısmı hosted platformda veya Pro’dadır.
4. **Tarama ve alarmı Vela’ya devretmek varsayılmamalı.** İncelediğim resmî açık kaynak çekirdek dokümanlarında genel bir piyasa çapında tarayıcı API’si tanımlanmıyor. Hosted platformda watchlist ve belirli toolkit ekranları var; eski Strategy Screener 14 Kasım 2026’da emekliye ayrıldı. Borsam’ın mevcut tarama ve alarm katmanları korunmalı; AI yalnız öneri/önizleme/onay köprüsü olmalı.
5. **Lisans ve attribution kontrol edilmeli.** Vela çekirdeği Apache-2.0, ancak NOTICE görünür Vela attribution’u istiyor. Mevcut `watermark: false` ayarı **symbol watermark**’ı kapatır; Vela attribution mark’ı ayrı `renderer.attribution` özelliğidir. Kodda attribution açıkça kapatılmadığı için varsayılan mark’ın korunması beklenir; runtime kontrolü yapılmalı. PineTS/@luxalgo/vela-pinets ayrıca AGPL-3.0; ticari/closed-source dağıtım için ayrı değerlendirme gerekir.
6. **Sürüm notu:** Yerel paket `@luxalgo/vela` **0.11.5**; npm’de kontrol edilen güncel sürüm **0.11.7**. Güncelleme otomatik yapılmadı. 0.11.7’ye geçiş, test/build ve Capacitor regresyonlarıyla ayrı bir iş olmalı.

## 2. Sürüm ve kaynak metodu

Araştırma, resmî dokümantasyon, resmî blog/GitHub, npm metadata ve yerel kurulu paket dokümanları/API tanımlarıyla yapıldı. Pazarlama sayfalarındaki iddialar bağımsız test sonucu olarak kabul edilmedi.

| Öğe | Araştırma anındaki durum |
|---|---|
| Yerel `@luxalgo/vela` | **0.11.5**, Apache-2.0 |
| Yerel `@luxalgo/vela-ui` | **0.4.7**, Apache-2.0 |
| Yerel `@luxalgo/vela-pinets` | **0.3.7**, AGPL-3.0-only |
| Yerel `pinets` peer | **0.13.2**, AGPL-3.0-only |
| npm `@luxalgo/vela` latest | **0.11.7**; 0.11.6/0.11.7 changelog’unda heatmap performans ve yüksek DPI ikon/netlik düzeltmeleri var |
| Yerel çizim registry ölçümü | `drawingTypes()` **79 kayıt**, 11 registry grubu döndürdü |
| Resmî pazarlama sayısı | Farklı sayfalarda **66**, eski/başka dokümanda yaklaşık **67**, güncel çekirdek dokümanında **79** görünüyor; tek sabit sayı olarak kullanılmamalı |

**Sayısal sonuç:** 79 sayısı bu araştırmada yerel 0.11.5 paketinin gerçek registry ölçümüdür. 66/67/79 farkı; sürüm, katalog, toolbar grubu ve pazarlama kapsamı farkından kaynaklanabilir. Borsam’da araç sayısı pazarlama metninden değil, kurulu sürümün `drawingTypes()` çıktısından alınmalı.

## 3. Vela’nın açık kaynak çekirdeği ne sağlıyor?

| Katman | Ne var? | Borsam için anlamı |
|---|---|---|
| Renderer | Native **WebGL2**, Canvas2D fallback; headless kullanım mümkün | Mevcut grafik render motoru zaten Vela. Yeni bir tuval motoru yazmak yerine mevcut API kullanılabilir. |
| Workspace | Tek grafik veya çoklu grafik grid; ortak topbar, drawing toolbar, object tree, data window, bottom bar, keyboard map, layout/sync/persist | Çoklu grafik, ortak durum ve mobil/masaüstü UX için hazır bir iskelet. |
| Native indikatörler | Resmî dokümantasyonda **70+** built-in study; moving averages, bands, oscillators, volume/overlay vb. | Hazır indikatörler için ayrı script motoru gerekmez. Tam sayı sürüme ve katalog tanımına göre doğrulanmalı. |
| Çizim modeli | Zaman+price ankrajlı nesneler; JSON `toJSON`/`fromJSON`, undo/redo, style, lock, z-order, selection | AI’nin çizim planını aynı ortak modele taşıyıp kullanıcı nesnelerini koruyacak bir katman kurulabilir. |
| Çizim araçları | Trend/ray/channel/Fibonacci/patterns/shapes/text/icons; measure, eraser, magnet ve stay-in-drawing-mode; toolbar, quick settings, full settings, named styles | Manuel çizim ve AI çizimi için ortak model ve etkileşim zemini. |
| Veri sağlayıcıları | Custom provider portu; Binance/Coinbase/Hyperliquid provider girişleri; kendi bar dizisiyle offline kullanım | Borsam’ın BIST/EMTIA/FX provider’ı Vela’ya entegre edilmiş durumda. Veri kaynağı seçimi ayrıdır. |
| Scripting engine portu | Vela motoru pakette gelmez; addon veya kendi engine yazılır | PineScript için `@luxalgo/vela-pinets` gerekir; lisansı çekirdekten ayrıdır. |
| Plugin SDK | Chart types, renderer layers, native indicators, drawing tools, providers ve scripting port | Yeni renderer katmanı, özel araç veya entegrasyon için fork gerekmeden araştırılabilecek public seam’ler. |
| UI kit/tema | `@luxalgo/vela-ui`; `createTheme`, design tokens, component settings/part CSS, runtime tema geçişi | Mevcut dark/light yerine markaya uygun hazır temalar ve tutarlı menü/diyalog görünümü mümkün. |
| Localization | 19 resmî locale paketi içinde **Türkçe (`tr`)**; sayı/tarih/saat formatı ve arayüz metinleri | Borsam zaten Türkçe locale kaydı yapıyor; çeviri işini sıfırdan yazmaya gerek yok. |
| Agent desteği | Pakette sürümle eşleşen docs, `llms.txt`, agent skills ve UI component manifest’i | Kod ajanlarının Vela’yı doğru sürümle kullanması için yerel referans var. |

Kaynaklar: [Vela GitHub / README](https://github.com/LuxAlgo/Vela), [Vela installation](https://docs.luxalgo.com/vela/user/installation), [Vela scripting engines](https://docs.luxalgo.com/vela/user/scripting-engines).

### Çekirdekte otomatik varsayılmaması gerekenler

- Hosted **Quant** sohbeti, Quant API ve Quant backtest loop’u.
- LuxAlgo hesabı, plan kotası, bulut workspace/watchlist senkronu.
- Hosted **Price Alert / Custom Alert** sunucu değerlendirmesi, push/email/Telegram/Discord/Slack dağıtımı.
- **800+ LuxAlgo Library** araçları; bunlar çekirdeğin 70+ native study’lerinden ayrıdır ve kendi lisans/plan koşullarına tabidir.
- Genel piyasa çapında tarama motoru ve BIST’e özel veri/analiz.
- Footer attribution’suz, white-label dağıtım; bu ancak uygun ticari lisansla mümkündür.

## 4. Çizim ve profesyonel UX araştırması

### 4.1 Çekirdek/workspace çizim modeli

Resmî drawing dokümanına göre nesneler **time + price veri uzayında** ankrajlanır; pan, zoom, timeframe ve yeniden yükleme boyunca mumlarla hizalı kalır. Model core-owned’dır; `toJSON()`/`fromJSON()` ile JSON olarak taşınır. Renderer desteklemezse bile model/undo/serialize çalışabilir; interactive `add` ise renderer’ın `userDrawings` yeteneğine bağlıdır. Bu nedenle AI çizim planı, piksel koordinatı yerine bar/zaman+fiyat çapası ve nesne kimliği taşımalı.

Workspace/workspace-drawing dokümantasyonunda öne çıkan etkileşimler:

- Solda gruplanmış dikey toolbar; last-used tool simgesi ve flyout.
- Measure, eraser, weak/strong magnet ve stay-in-drawing-mode.
- Seçili nesnede hızlı ayar popover’ı; tam panel: görünüm, etiket, noktalar, timeframe görünürlüğü.
- Renk, çizgi kalınlığı/dash, dolgu, ok başları, etiket metni ve yazı stili.
- Named style templates, tool defaults, reset to default.
- Çoklu seçim, toplu stil/değişiklik, kilit, kopyalama, z-order, object tree.
- Shift ile 45° açı sabitleme; klavye ile undo/redo, kopyala/yapıştır, silme ve nudge.

**Borsam için uygun model:** Manuel kullanıcı çizimi + AI çizimi aynı `chart.drawings` modelinde yaşamalı; ancak her nesneye `owner: 'user' | 'assistant'` ve `proposalId` gibi uygulama metadata’sı eklenmeli. AI, kullanıcı nesnesini sessizce silmemeli veya stilini değiştirmemeli.

Kaynaklar: [Vela drawing tools](https://docs.luxalgo.com/vela/user/drawing-tools), [Vela plugin SDK](https://docs.luxalgo.com/vela/contributing/plugin-sdk), [Vela Workspace](https://docs.luxalgo.com/vela/user/workspace).

### 4.2 Hosted Quant çizim davranışı — iyi UX referansı

Resmî Quant drawing dokümanı ve Quant drawing blog’u şu davranışları gösteriyor:

- Çizim gerçek grafik mumlarına dayanır; ekran görüntüsünden tahmini fiyat üretmez.
- Yalnız **kapalı mumlar** kullanılır; forming candle seviyeyi kaydırmaz.
- Her seviyede fiyat/etiket gösterilir ve yanıtta fiyat kontrolü yapılabilir.
- AI çizimleri normal düzenlenebilir nesnelerdir; varsayılan olarak kilitli olabilir, kullanıcı kilidi açıp düzenleyebilir.
- AI’nın kendi nesneleri için toplu temizleme vardır; **kullanıcının çizimleri dokunulmaz**.
- Tek istek en fazla 60 çizim, grafik başına Quant çizimi en fazla 150 olarak belirtilir.
- Symbol/timeframe değişimi veya durdurma durumunda yarım kalan işlem geri alınır; önceki işaretleme korunur.
- Anlık analiz için markup, her yeni barda güncellenecek/alarma bağlanacak şey için ise script/indikatör önerilir.
- Cursor/glow animasyonu ve house-style tutarlılığı görsel referans olarak kullanılabilir; bunların hosted Quant özelliği olduğu unutulmamalı.

Kaynaklar: [Quant drawing](https://docs.luxalgo.com/platform/quant/drawing), [Quant drawing blog](https://www.luxalgo.com/blog/quant-now-draws-on-your-vela-charts/), [Quant FAQ](https://docs.luxalgo.com/platform/quant/faq).

### 4.3 Mobil ve platform UX

Resmî mobil dokümantasyonunda alt çubuk şu girişleri içeriyor: **symbol, interval, indicators, drawings, paper trading, chart settings, more**. Drawings girişinde arama, favoriler, magnet, eraser ve measure bulunuyor. Quant’a grafik bağlamıyla soru sorulabiliyor; alarm ve Quant tabları ayrı. Bu, hosted Vela mobil uygulamasının UX referansıdır; npm workspace’in her mobil davranışını birebir sağladığını göstermez.

Kaynak: [Vela mobile](https://docs.luxalgo.com/platform/apps/mobile).

### 4.4 Borsam’a aktarılacak profesyonel desenler

| Desen | Önerilen Borsam davranışı |
|---|---|
| Önizleme → onay → animasyonlu uygulama | AI önce hayalet/önizleme nesneleri ve işlem özeti gösterir; kullanıcı “Animasyonla uygula” der; onaylanmadan nesne kaydedilmez. |
| Hızlı stil çubuğu + tam panel | Seçimde renk/kalınlık/dash/dolgu; gear ile etiket, nokta, timeframe ve named styles. |
| Owner-aware object tree | Kullanıcı/AI rozeti, gizle, kilit, sil, grupla, z-order; AI yalnızca kendi owner nesnelerine müdahale edebilir. |
| Named house styles | “Destek”, “Direnç”, “Trend”, “Senaryo”, “Eğitim” gibi Borsam’a ait presets; Vela logolu kopyalama değil. |
| Mobil bottom sheet | Ara, favoriler, magnet, eraser, measure; küçük ekranda hızlı stil ve nesne listesi. |
| Atomic AI scene | Birden çok nesne tek proposal olarak sunulur; apply/rollback tek işlemdir, yarı çizim bırakılmaz. |
| Reduced motion | Sistem `prefers-reduced-motion` tercihinde animasyon kısaltılır veya atlanır; içerik kaybolmaz. |
| Explanation beside object | AI’nın neden çizdiği kısa not/label ile gösterilir; kesin al/sat vaadi verilmez. |

### 4.5 Metin wireframe örneği

```text
┌────────────────────────────── Grafik ──────────────────────────────┐
│ THYAO  1D  [İndikatör] [Çizim] [Alarm] [Tema]                     │
│                                                                    │
│                 mumlar + kullanıcı/AI çizimleri                    │
│                                                                    │
│  AI önerisi: 3 nesne • THYAO • 1D • kapalı mumlar                  │
│  [Hayalet önizleme]  [Animasyonla uygula]  [Vazgeç]                │
└────────────────────────────────────────────────────────────────────┘

Seçili nesne: [Renk] [Kalınlık] [Çizgi] [Dolgu] [Yazı] [Noktalar]
              [Zaman dilimleri] [Stiller] [Kilit] [Sil]
Nesne ağacı:  Kullanıcı / AI rozeti • gizle • kilit • grup • sırala
```

Mobil referans düzeni:

```text
Alt bar: Sembol | Aralık | İndikatör | Çizim | Ayarlar | Daha fazla
Çizim sayfası: Ara • Favoriler • Magnet • Eraser • Measure
```

**Resmî görsel referanslar:**

- [Vela drawing tools overview](https://docs.luxalgo.com/vela/user/drawing-tools)
- [Quant drawing overview](https://docs.luxalgo.com/platform/quant/drawing)
- [Quant close-up drawing examples](https://docs.luxalgo.com/images/quant/drawing/closeups/drawings-detail-4k.webp)
- [Vela Workspace grid](https://docs.luxalgo.com/vela/user/workspace)

Bu bağlantılar referans amacıyla verilmiştir; AI tarafından üretilmiş sahte Vela ekranı olarak kullanılmamalı.

## 5. İndikatör, tarama ve alarm araştırması

Kaynaklar: [Vela GitHub / indicators](https://github.com/LuxAlgo/Vela#indicators), [Vela scripting engines](https://docs.luxalgo.com/vela/user/scripting-engines), [Vela pricing](https://vela.dev/pricing/).

### 5.1 İndikatör katmanları

1. **Native built-in studies:** Çekirdekle gelir; 70+ olarak dokümante edilir.
2. **Custom Pine/strategy:** Ayrı scripting engine gerekir; `@luxalgo/vela-pinets` + `pinets` kullanılır. Mevcut Borsam `PineWorkerEngine` kullanıyor.
3. **LuxAlgo Library:** Hosted/platform tarafında 800+ araç iddiası var; npm çekirdeğinin parçası değildir. Ücretsiz/ticari kullanım koşulları ayrıdır.
4. **AI-generated script:** Quant/LuxAlgo hosted servisi kodu yazıp doğrulayabilir; Borsam’ın kendi AI API’si bu servisi otomatik kullanmaz.

Kaynaklar: [Alerts introduction](https://docs.luxalgo.com/platform/alerts/introduction), [Strategy Screener retirement](https://docs.luxalgo.com/platform/alerts/screener-alerts), [LuxAlgo TC2000 comparison](https://www.luxalgo.com/blog/tc2000-stock-screener-review/) (satıcı iddiası).

### 5.2 Tarama / screener

- İncelediğim resmî açık kaynak Vela dokümanlarında genel bir market-wide scanner API’si tanımlanmıyor; bu, her olası üçüncü taraf eklentinin yokluğu anlamına gelmez.
- Hosted platformda watchlist ve belirli LuxAlgo toolkit screener’ları var; bunlar seçili sembol/toolkit kapsamlıdır.
- Eski **Strategy Screener and its alerts retired on November 14, 2026** notu, yeni Strategy Screener alarmlarının kullanılmayacağını söylüyor; yerine Price/Custom Alerts ve Quant öneriliyor.
- LuxAlgo’nun TC2000 karşılaştırma blog’unda “Vela does not scan the market” iddiası var; bu satıcı iddiasıdır ve bağımsız benchmark değil, fakat çekirdek dokümantasyonuyla tutarlı bir sınırdır.
- Mevcut `borsam/src/scanner.js`, Worker taraması ve radar/cloud ekranları bu nedenle ayrı uygulama katmanı olarak kalmalı. Vela yalnız adayları grafikte açmak ve analiz sonuçlarını göstermek için kullanılabilir.

Kaynaklar: [Alerts introduction](https://docs.luxalgo.com/platform/alerts/introduction), [Creating alerts](https://docs.luxalgo.com/platform/alerts/creating-alerts).

### 5.3 Alarm

Hosted Vela alarm modeli:

- Price Alert: fiyat seviyesi, kanal, hareket vb.
- Custom Alert: indikatör/strategy koşulu; Quant ile önerebilir.
- Sunucuda çalışır; historical preview sunar; frequency, active/ending schedule ve destinations seçilir.
- Fiyat çizimine alarm eklenebilir; çizim taşınınca koşul güncellenebilir.
- Plan kotaları ve forming-bar kısıtları vardır; Free custom alert’lar kapalı bar kullanır.
- Push, email, webhook, Telegram, Discord, Slack gibi delivery’lar hosted platform/plan altyapısıdır.

**Borsam çıkarımı:** Mevcut yerel alarm ve kaçırılmış alarm/Worker katmanları korunmalı. AI alarm önerisi, koşul + historical preview + kullanıcı onayı kartı üretmeli; “arka planda çalışıyor” iddiası ancak gerçek backend/push varsa verilmeli. Vela’nın hosted alarm API’si custom BIST provider’a otomatik bağlanmaz.

## 6. Quant ve AI/MCP araştırması

### Quant nedir?

Resmî Quant dokümanı Quant’ı chart yanında çalışan bir coding agent olarak tanımlar: chart okur, Pine/strategy yazar ve onarır, geçmişte doğrular, onaylı çalıştırır; symbol/timeframe/layout ayarlar, gerçek çizimler yapar, watch mode ve teach mode sunar. Bu, genel bir sohbet modelinden farklıdır; hosted LuxAlgo altyapısı ve plan kullanımına bağlıdır.

Kaynak: [Quant introduction](https://docs.luxalgo.com/platform/quant/introduction).

### LuxAlgo MCP nedir?

17 Aralık 2026 tarihli resmî blog, hosted `https://mcp.luxalgo.com/mcp` üzerinden dış ajanların Quant ve live Vela workspace’i kontrol edebildiğini anlatır:

- `quant_generate_pine_script`, `quant_validate_pine_script`, `quant_backtest_script` ve backtest loop araçları;
- `vela_set_chart`, `vela_add_indicator`, `vela_set_indicator_settings`, `vela_mark_up_chart`, `vela_draw_on_chart`, `vela_read_chart`;
- LuxAlgo hesabı/plan kullanımı, OAuth ve sunucu tarafı Pine/backtest altyapısı;
- AI’nın yalnızca kendi çizimlerini kaldırması ve plan entitlement’larına uyması.

Bu, Borsam’ın mevcut MCP köprüsünün yerine otomatik geçilmesi gereken bir servis değildir. **Seçenek olarak değerlendirilebilir**, ancak hesap, plan, veri gizliliği, lisans ve ağ bağımlılığı ayrı karar gerektirir.

Kaynak: [Connect Your Own AI to Quant and Vela](https://www.luxalgo.com/blog/connect-your-ai-to-quant-and-vela/).

### Borsam için önerilen asistan mimarisi

```text
Kullanıcı isteği
  → Borsam AI API / mevcut sohbet paneli
  → read-only araçlar (quote, candles, scan, chart state)
  → ActionProposal (symbol/TF, operations, neden, risk/veri notları)
  → Önizleme kartı + hayalet grafik + historical preview (varsa)
  → Kullanıcı onayı
  → Tek atomik apply / rollback
  → Animasyon + object-tree + denetim izi
```

Öneri nesnesinin asgari alanları:

```js
{
  id: 'proposal_...',
  owner: 'assistant',
  symbol: 'BIST:THYAO',
  timeframe: '1D',
  kind: 'drawing' | 'watchlist' | 'alert' | 'indicator' | 'scan',
  operations: [ /* doğrulanmış, sınırlı işlem listesi */ ],
  evidence: { bars: 'closed', asOf: '...', source: '...' },
  preview: { thumbnail: '...', summary: '...' },
  status: 'draft' | 'approved' | 'applied' | 'rejected' | 'rolled_back'
}
```

**Güven kuralı:** `status: draft` iken grafikte, watchlistte veya alarm servisinde hiçbir kalıcı değişiklik yapılmaz. Onaydan sonra da işlem tek atomik apply olmalı; hata/iptalde önceki durum geri alınmalı.

## 7. Tema, locale ve veri sağlayıcı

Kaynaklar: [Vela theming](https://docs.luxalgo.com/vela/ui/theming), [Vela options](https://docs.luxalgo.com/vela/user/options).

### Tema

`createTheme` ile chart renkleri ve UI kit token’ları birlikte kurulabilir: `base`, `accent`, `radius`, `font`, `tokens`, `components`. `registerTheme` ile named tema, `checkTheme` ile kontrast/geçersiz token kontrolü mümkündür. Bileşen CSS’i `css` tag’iyle ve public part contract’iyle yazılır; kaynaktan gelen JSON CSS’si varsayılan olarak güvenli değildir (`allowCss` ayrıca düşünülmeli).

Borsam’da şu an dark/light geçişi ve `ws.setTheme(...)` var. Sonraki UX işi için öneri: mevcut renkleri koruyup `createTheme` ile Borsam markasına uygun ** karanlık/açık + tek accent + radius/font token’ları** tanımları eklemek; hazır tema rewrite’ı değil.

Kaynak: [Vela localization](https://docs.luxalgo.com/vela/user/localization).

### Türkçe locale

Resmî paketlerde `tr` mevcut. Borsam `registerLocale(tr)` ve workspace `locale: 'tr'` kullanıyor. Yeni menülerde de Vela mesajlarına ek olarak kendi Türkçe metinleri tutulmalı; grafik ekseni/etiket formatı ile uygulama metni birbirine karıştırılmamalı.

Kaynaklar: [Vela data providers](https://docs.luxalgo.com/vela/user/data-providers), [Vela Workspace](https://docs.luxalgo.com/vela/user/workspace).

### Veri sağlayıcı / persistence

Vela custom provider portu, kendi bar kaynağını ve subscribe’ı kabul eder. Borsam’ın `MarketProvider` zinciri (Worker REST → TV → Yahoo → cache) buna uyarlanmış durumda. `persist` workspace state’i localStorage veya custom adapter ile koruyabilir; bare core’da çizim JSON’unun host tarafından saklanması gerekir.

**Veri kaynağı henüz kullanıcı kararı değil.** Bu raporda Worker, doğrudan Yahoo, TV veya LuxAlgo veri servisi arasında nihai seçim yapılmadı; mevcut fallback zinciri korunmalı ve seçim ayrı değerlendirilmeli.

## 8. Lisans, attribution ve Pro/platform farkları

Kaynaklar: [Vela GitHub / license and attribution](https://github.com/LuxAlgo/Vela#license-and-attribution), [yerel NOTICE](borsam/node_modules/@luxalgo/vela/NOTICE), [Vela FAQ](https://docs.luxalgo.com/vela/user/faq), [Vela pricing](https://vela.dev/pricing/).

### Açık kaynak çekirdek

- Vela çekirdeği **Apache-2.0**; ticari kullanım dahil ücretsiz.
- `NOTICE`, chart gösteren her sayfa/ekranda görünür Vela attribution’u ister.
- Built-in mark varsayılan olarak gösterilir. Kapatmak yalnız aynı sayfa/ekranda eşdeğer görünür **“Vela” adı + proje bağlantısı** varsa izin verilir; attribution’suz kaldırmak izin verilmez.
- Redistribution’da Apache §4(d) gereği NOTICE’sinin readable kopyası korunmalı.

**Borsam kontrolü:** `borsam/src/main.js` içinde `watermark: false` var; yerel dokümantasyona göre bu **symbol watermark** tercihidir, attribution mark’ı değildir. Attribution için ayrı `renderer.attribution` bayrağı vardır ve mevcut kodda açıkça `false` yapılmamıştır. Bu nedenle mevcut varsayılan Vela mark’ının ekranda kalması beklenir; dağıtım öncesi runtime görüntü ve NOTICE kontrolü yapılmalı. `watermark` ile attribution’u birbirine karıştırmamak gerekir. Bu rapor hukuki danışmanlık değildir.

### PineTS

`pinets` ve `@luxalgo/vela-pinets` **AGPL-3.0-only**. Vela’nın ayrı paket olması, AGPL yükümlülüğünü çekirdekten ayırır ama uygulamada bu yükümlülüğü ortadan kaldırmaz. Closed-source ticari dağıtım için separate commercial license gerekir; buna göre mevcut Pine kullanımı bir karar noktasıdır.

### Vela Pro / ticari

Resmî pricing sayfasında open-source core’a ek olarak Vela Pro, PineTS commercial license ve LuxAlgo Library commercial license bulunuyor. Sayfadaki güncel iddialar arasında Developer **$1,199/dev/year**, Business **$20,000/year**, Enterprise custom fiyat ve white-label/attribution’suz kullanım var. Bunlar satıcı fiyat/lisans ifadesidir; satın alma kararı bu raporda verilmedi.

Pro’nun çekirdeğe eklediği özellikler arasında footprint/TPO/orderflow, built-in Pine editor, white-label ve attribution’suz builds sayılabilir. Hosted Quant, Library, alert ve bulut özellikleri de ayrı plan/altyapı kapsamındadır.

## 9. Dokümantasyon çelişkisi: custom drawing tool

Kaynaklar: [yerel 0.11.5 plugin SDK](borsam/node_modules/@luxalgo/vela/docs/contributing/plugin-sdk.md), [0.11.7 drawing tools](https://docs.luxalgo.com/vela/user/drawing-tools), [Vela Pro custom tools](https://docs.luxalgo.com/vela-pro/charts/drawings/custom-tools).

Bu araştırma sırasında iki resmî kaynak farklı konuşuyor:

- Yerel **0.11.5** plugin SDK ve npm **0.11.7** drawing docs, `defineDrawing` ile host/plugin’in fork yapmadan custom drawing tool kaydedebildiğini; namespaced string type key, toolbar, placement, handles, settings, undo ve saving desteklendiğini söylüyor. Yerel paket gerçekten `defineDrawing` ve `registerDrawingType` export’ları içeriyor.
- `vela-pro/charts/drawings/custom-tools` sayfası ise host uygulamanın dinamik kayıt yapamadığını, 79 built-in key’lik closed union ve internal renderer dispatch nedeniyle core’a katkıda bulunulması gerektiğini söylüyor.

**Sonuç:** Bu çelişki sürüm/Pro/private-docs farkından kaynaklanıyor olabilir; çözülmeden custom drawing mimarisine geçilmemeli. En güvenli yaklaşım:

1. Önce built-in tools + `drawings.groups` + `setToolDefaults`/`setToolTemplates` ile ihtiyaç test edilmeli.
2. Gerçek yeni geometri gerekiyorsa sabit sürümde küçük bir prototype: register → toolbar → place → edit → save/restore → mobile → build.
3. Prototype başarısızsa renderer layer veya app-owned drawing model’i alternatif olarak değerlendirilmeli; Vela fork’una otomatik geçilmemeli.

Ayrıca drawing API’si dokümantasyonda **1.0 öncesi değişebilir** olarak işaretlenmiş; sürüm pin’lemek ve regression testleri şart.

## 10. Mevcut Borsam ile eşleşme

| Mevcut durum | Araştırma sonucu |
|---|---|
| `new VelaWorkspace('#chart', ...)` | Zaten workspace kullanılıyor; multi-chart için hazır iskelet var. |
| `MarketProvider('BIST'|'EMTIA'|'FX')` | Özel provider entegrasyonu var; veri seçimi ayrı karar. |
| `registerLocale(tr)` + `locale: 'tr'` | Türkçe Vela arayüzü için hazır altyapı var. |
| `PineWorkerEngine` | Pine motoru zaten worker üzerinden kullanılıyor; AGPL kararı gerekiyor. |
| `chart.drawings.toJSON/fromJSON`, `AutoDraw` | Çizim kalıcılığı ve animasyon temeli var; ortak approval/owner katmanı eklenebilir. |
| Dark/light `setTheme` | Tema geçişi var; `createTheme` ile daha zengin markalı temalar mümkün. |
| Mevcut sohbet paneli + AI/MCP araçları | Panel korunmalı; alt menü ve onay/önizleme katmanı genişletilmeli. |
| Yerel tarama/alarm/user-state | Vela’nın hosted scanner/alert’inin yerine geçmez; uygulama katmanı olarak korunmalı. |
| `watermark: false` | Symbol watermark tercihidir; attribution değil. Attribution’u ayrıca `renderer.attribution` ile doğrulamak gerekir. |

## 11. Önerilen yol haritası

### P0 — Güvenlik ve temel tutarlılık

1. Attribution/NOTICE ve Pine lisans durumunu netleştir; `renderer.attribution` varsayılanını ve görünür Vela bağlantısını runtime’da doğrula.
2. 0.11.5 → 0.11.7 yükseltmeyi ayrı bir test/build işi olarak planla; sürümü pin’le.
3. AI action sözleşmesini `draft/proposal → onay → atomic apply → rollback` şeklinde standardize et.
4. Tüm mutating araçlar için kullanıcı onayı; read-only araçlarla mutation’ı ayır.

### P1 — Profesyonel çizim ve asistan UX

5. Mevcut Vela toolbar’ı koru; quick settings, named styles, object tree/owner badges ve mobil bottom sheet için uygulama katmanı hazırla.
6. AI çizimini ortak `chart.drawings` modeline bağla; kullanıcı nesnelerini koru, proposal ID ve owner metadata’sı tut.
7. Animasyonu tek ortak pipeline’a bağla: hayalet önizleme → onay → animasyonlu apply → doğrulama/undo. Reduced-motion’u destekle.
8. Mevcut sohbet panelini koru; alt menüde **Analiz / Tarama / İzleme / Alarm / Çizim / Tema** girişlerini geliştir.

### P2 — Tarama, alarm ve opsiyonel hosted servisler

9. Scanner sonuçlarından “grafikte aç / izlemeye ekle / alarma bağla / çiz” eylemlerini onay kartlarıyla sun.
10. Alarm önerisinde koşul, kapalı-bar kuralı, historical preview ve delivery sınırını göster; gerçek backend olmadan push vaadi verme.
11. LuxAlgo Quant/MCP veya hosted data seçeneklerini ancak kullanıcı, lisans, gizlilik ve maliyet kararından sonra değerlendir.
12. Çoklu grafik, sync ve cloud state’i ancak gerçek kullanıcı ihtiyacı varsa genişlet.

### Bilinçli yapılmayacaklar

- Vela’yı kaldırıp kendi renderer/chart engine’ini sıfırdan yazmak.
- Mevcut sohbet panelini kaldırmak veya AI’yi yalnız harici MCP aracına indirgemek.
- AI’nin listeleri, alarmları veya çizimleri onay olmadan değiştirmesi.
- Vela’nın BIST tarayıcı/alarm/push servisi sağladığını varsaymak.
- Veri kaynağını kullanıcı kararı olmadan tek bir servise zorlamak.

## 12. Açık kararlar

1. Veri kaynağı: mevcut Worker → TV → Yahoo zinciri mi, LuxAlgo/başka servis mi, yoksa hibrit mi?
2. Pine için AGPL uyumu mı, ticari lisans mı, yoksa Pine kullanmayan alternatif mi?
3. 0.11.7 yükseltmesi şimdi mi, yoksa 0.11.5 pin’lenip sonra mı?
4. Özel drawing tool prototype’u gerekli mi, built-in araçlar + templates yeterli mi?
5. Hosted Quant/MCP kullanılacak mı; LuxAlgo hesabı, plan ve veri gizliliği kabul edilebilir mi?
6. Arka planda alarm/push için gerçek backend var mı, yoksa yalnızca uygulama açıkken değerlendirme mi?

## 13. Kaynaklar ve doğrulama notları

### Resmî Vela / LuxAlgo

- [Vela drawing tools](https://docs.luxalgo.com/vela/user/drawing-tools) — toolbar, settings, JSON model, custom tools, code API.
- [Vela plugin SDK](https://docs.luxalgo.com/vela/contributing/plugin-sdk) — `defineDrawing`, renderer layers, providers/engines.
- [Vela Workspace](https://docs.luxalgo.com/vela/user/workspace) — layouts, sync, object tree, persistence, shared chrome.
- [Vela data providers](https://docs.luxalgo.com/vela/user/data-providers) — custom provider ve bundled provider girişleri.
- [Vela scripting engines](https://docs.luxalgo.com/vela/user/scripting-engines) — ayrı engine, PineTS, AGPL.
- [Vela options](https://docs.luxalgo.com/vela/user/options) — drawings, animations, themes ve renderer seçenekleri.
- [Vela theming](https://docs.luxalgo.com/vela/ui/theming) — `createTheme`, tokens, components, CSS cascade.
- [Vela localization](https://docs.luxalgo.com/vela/user/localization) — Türkçe dahil locale paketleri.
- [Vela coding agents](https://docs.luxalgo.com/vela/user/coding-agents) — sürümle eşleşen docs/skills/llms.txt.
- [Vela GitHub](https://github.com/LuxAlgo/Vela) — mimari, lisans ve README.
- [Vela release v0.11.7](https://github.com/LuxAlgo/Vela/releases/tag/v0.11.7) — sürüm ve changelog.
- [Vela pricing](https://vela.dev/pricing/) — open-source/Pro/ticari lisans iddiaları.
- [Vela NOTICE (yerel paket)](borsam/node_modules/@luxalgo/vela/NOTICE) — attribution koşulu.

### Quant / platform / mobil / alarm

- [Quant introduction](https://docs.luxalgo.com/platform/quant/introduction) — Quant kapsamı ve onaylı çalışma.
- [Quant drawing](https://docs.luxalgo.com/platform/quant/drawing) — kapalı mumlar, owner koruması, limitler, script vs markup.
- [Quant FAQ](https://docs.luxalgo.com/platform/quant/faq) — limitler ve kullanıcı çizimi koruması.
- [Connect your own AI to Quant and Vela](https://www.luxalgo.com/blog/connect-your-ai-to-quant-and-vela/) — hosted MCP ve live chart kontrolü.
- [Vela mobile](https://docs.luxalgo.com/platform/apps/mobile) — mobil alt bar, Quant, watchlist ve alarm tabları.
- [Alerts introduction](https://docs.luxalgo.com/platform/alerts/introduction) — hosted alarm türleri, plan limitleri, sunucu değerlendirme.
- [Creating alerts](https://docs.luxalgo.com/platform/alerts/creating-alerts) — historical preview, drawing alert, frequency ve destinations.
- [Strategy Screener retirement](https://docs.luxalgo.com/platform/alerts/screener-alerts) — 14 Kasım 2026 emeklilik notu.
- [LuxAlgo TC2000 comparison](https://www.luxalgo.com/blog/tc2000-stock-screener-review/) — satıcı taraflı “market-wide scanner yok” iddiası; bağımsız kanıt değil.

### Yerel doğrulamalar

- `borsam/node_modules/@luxalgo/vela/package.json`: 0.11.5 / Apache-2.0.
- `borsam/node_modules/@luxalgo/vela-ui/package.json`: 0.4.7 / Apache-2.0.
- `borsam/node_modules/@luxalgo/vela-pinets/package.json` ve `pinets/package.json`: AGPL-3.0-only.
- Yerel `drawingTypes()` çalıştırması: **79** drawing kaydı.
- npm metadata: `@luxalgo/vela@0.11.7` latest; 0.11.7 tarball dokümanlarında custom `defineDrawing` bölümü ve 79 araç kataloğu var.
- `borsam/src/main.js`, `borsam/src/yahoo.js`, `borsam/src/draw.js`: mevcut workspace/provider/locale/Pine/drawing entegrasyonu.

---

**Sonuç:** Vela’yı kaldırmak yerine, mevcut Vela altyapısını **onaylı AI asistanı, profesyonel çizim yönetimi ve hazır tema/UX katmanlarıyla** güçlendirmek en düşük riskli ve en hızlı yol. Önce lisans/attribution ve onay sözleşmesi, sonra çizim UX’i, en son hosted servis/veri kaynağı kararları ele alınmalı.
