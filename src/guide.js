// AI ajanları için kendinden açıklamalı HTTP kullanım kılavuzları (/llms.txt, /llms-full.txt, /guide, /openapi.json).
import { WORKER_VERSION, APP_VERSION, APP_BUILD, SCHEMA_VERSION } from './lib/version.js';
import { TRUST_PROTOCOL, AGENT_LIMITS } from './lib/agent.js';

export function buildLlmsTxt(origin) {
  const base = origin || 'https://borsam-mcp.workers.dev';
  return `# Borsam v7 Hibrit MCP Sistemi (v${WORKER_VERSION})
> BIST 30/50 tarama, 630+ hisse/altın/döviz verisi, teknik analiz (destek/direnç, FVG, order block, formasyon, Fibonacci, piyasa yapısı YT/YD/AT/AD, 0–100 skor) ve telefon split-screen canlı grafik çizimi/ekran görüntüsü. Sürüm: worker ${WORKER_VERSION} · uygulama ${APP_VERSION} (derleme ${APP_BUILD} · şema ${SCHEMA_VERSION}).

## Hızlı Giriş
- MCP Streamable HTTP: POST ${base}/mcp (JSON-RPC 2.0, Authorization: Bearer <TOKEN>)
- REST API: ${base}/api/* (Authorization: Bearer <TOKEN>)
- Tam Kılavuz (Markdown): GET ${base}/llms-full.txt
- **Skill (tek istek)**: GET ${base}/skill.md → ne zaman kullanılır + güven protokolü (S1–S6) + 3 tarif
- Makine-okunur sözleşme: GET ${base}/contract.json
- Görsel HTML Kılavuz: GET ${base}/guide
- OpenAPI 3.1 Şeması: GET ${base}/openapi.json
- Sağlık & Telefon Durumu: GET ${base}/health
- **Ajan Sözleşmesi (makine-okur JSON): GET ${base}/contract.json** — bütçe, dedupe/döngü eşikleri, hata kodları, yasaklar

## Çalışma Mantığı
1. **Bulut araçları (7/24 — telefon kapalı olsa da çalışır):** search_assets, get_market_status, get_quote, get_candles, get_full_analysis, get_scorecard, get_support_resistance, get_structure, get_fvg, get_order_blocks, get_patterns, get_fibonacci, get_trendlines, scan_bist, **get_data_health, get_session_digest, get_agent_contract, test_signal, get_indicator_series, measure, get_confluence (v7.6)**.
2. **Telefon araçları (Borsam APK bağlı ve açık / split screen iken):** get_phone_status, open_asset, draw_layer, draw_custom_sketch, list_drawings, delete_drawings, undo_drawing, clear_drawings, capture_chart_image, get_watchlist, toggle_watchlist, manage_alerts, **get_chart_state, set_viewport, manage_replay, manage_indicators, run_pine, get_pine_output (v7.6)**.
3. Yatırım tavsiyesi değildir; veriler Yahoo Finance kaynaklı gecikmeli verilerdir.

## Ajan Sözleşmesi (v7.5.0 — zorunlu okuma)
Güçlü bir ajanın sistem üzerinde "manipülasyon" yapmaması ve gereksiz iş üretmemesi için sunucu tarafında
uygulanan kurallar (makine-okur hali: \`GET /contract.json\` veya \`get_agent_contract\`):

- **İş bir kez yapılır (dedupe):** Aynı araç + aynı argüman 2 sn içinde (telefon komutlarında 8 sn) tekrar
  çağrılırsa araç YENİDEN ÇALIŞTIRILMAZ; önceki sonuç \`meta.deduplicated:true\`, \`meta.dedupeReason\`
  (\`recent_identical_call\` | \`mutation_cooldown\`) ve \`meta.cacheAgeMs\` ile döner. Telefon çizimi bu sayede
  üst üste meşgul edilmez.
- **Kör döngü biter (loop guard):** Aynı araç + aynı argüman 3 kez üst üste hata verirse 4. çağrı
  \`{ok:false, code:"agent_loop_detected", stopRepeat:true}\` döner ve telefona hiç gitmez. Ajan argümanı
  değiştirmeli ya da kullanıcıya durumu bildirmelidir.
- **Dakikalık bütçe:** Yüksek maliyetli işler sınırlıdır (varsayılan: okuma ${AGENT_LIMITS.readCostPerMinute}, telefon ${AGENT_LIMITS.phoneCostPerMinute}, tarama ${AGENT_LIMITS.scanCostPerMinute} birim/dk).
  Aşılırsa \`{ok:false, code:"budget_exceeded", errorInfo:{retryable:true, retryAfterMs}}\` döner. Her yanıt
  \`meta.budget\` ile kalan bütçeyi gösterir; \`scan_bist\` 8 birimdir (dakikada 2-3 tarama yeterlidir).
- **Kanıtlı sayı (no fabrication):** Her zarf \`meta.transparency\` taşır:
  \`{numbersFrom:"tool_output", adviceGiven:false, disclaimer, delayed, dataQuality, scoringProfile, evidence:{tool, symbol, timeframe, asOf, barsUsed}}\`.
  Ajan bir sayıyı raporlarken bu kanıt bloğunu kullanmalı; \`evidence.asOf\` ve \`delayed\` aktarılmalıdır.
- **Veri dürüstlüğü:** \`get_data_health(symbol)\` → \`{reliability:{score,level,caveats[]}, analyzable, volume.complete, gaps, freshness}\`.
  \`analyzable:false\` ise ajan sayısal yorum YAPMAMALI, \`caveats[]\` alanını kullanıcıya aktarmalıdır.
- **Denetim izi:** \`get_session_digest\` oturumdaki tüm çağrıları, hata kodlarını, çizim/doğrulama sayılarını,
  guardrail olaylarını ve \`suggestions[]\` listesini döner. İş bitince çağırın; kullanıcıya "ne yaptım" özeti budur.
- **Yasaklar:** fiyat/RSI/hacim uydurmak, aynı başarısız çağrıyı argümanı değiştirmeden tekrarlamak, telefon
  bağlı değilken çizim/ekran görüntüsü istemek, al/sat/tut tavsiyesi ya da garanti getiri ifadesi kullanmak.
- **Hata taksonomisi:** Her hata \`errorInfo:{code, retryable, retryAfterMs, stopRepeat, guidance}\`
  taşır. \`retryable:false\` olan çağrı AYNEN tekrarlanmaz; \`guidance\` alanındaki düzeltme yapılır.

## İstemci Uyumluluğu (Önemli)
- **Cloudflare 1010 istisnası (D5):** Browser Integrity Check, Python \`urllib\` gibi varsayılan UA gönderen istemcileri \`HTTP 403 / error_code 1010 (browser_signature_banned)\` ile engelleyebilir. Geçici çözüm (HTTP istemcilerinde, uygulamanızı tanıtan açık UA ile): \`User-Agent: curl/8.5.0\` veya uygulama adınızı içeren açık bir UA. Kalıcı çözüm (yalnız kendi zone/custom domain veya route için): Cloudflare dashboard → Security → WAF → Custom Rules / Browser Integrity Check ayarında \`(http.request.uri.path eq "/mcp" or starts_with(http.request.uri.path, "/api/") or http.request.uri.path eq "/ws/phone")\` için yalnız Browser Integrity Check muafiyeti (Skip) kuralı tanımlayın; Managed Challenge'ı geniş kapsamda kapatmayın; Worker'a ulaşmadan oluştuğu için JSON-RPC zarfına dönüşmez. workers.dev adreslerinde Browser Integrity Check Cloudflare tarafından kapatılamaz; dashboard skip kuralı burada işe yaramaz. Tarayıcı WebSocket API'si User-Agent başlığını doğrudan ayarlayamaz; telefon köprüsü için güvenilir çözüm kendi custom domain/route kullanmaktır.
- **Kimlik doğrulama (D3/D4):** \`GET /health\` yapılandırma yoksa \`HTTP 503 {ok:false, configured:false, reason:"MCP_TOKEN missing"}\` döner; yapılandırma varsa \`version\`, \`workerVersion\`, \`appVersion\`, \`build\`, \`schemaVersion\`, \`changelog\` döner. Yetkisiz \`/mcp\` isteği \`HTTP 401\` + \`WWW-Authenticate: Bearer realm="borsam"\` + JSON-RPC \`-32001\` döner.
- Her istekte \`Authorization: Bearer <TOKEN>\` ve \`Accept: application/json, text/event-stream\` gönderin; \`initialize\` sonrası \`notifications/initialized\` (id'siz) göndermek önerilir.
- **Ortak zarf ve sürüm (D1/P3):** Tüm araçlar (\`get_quote\` dahil) \`ok\`, \`data\`, \`meta\` (\`asOf\`, \`fetchedAt\`, \`delayed\`, \`timezone\`, \`source\`, \`scoringProfile\`, \`version\`, \`workerVersion\`, \`appVersion\`, \`build\`, \`schemaVersion\`, \`changelog\`), \`warnings\`, \`error\` döner. \`asOf\` son KAPANMIŞ barın kapanış anıdır; \`sessionOpen\`, \`sessionClose\`, \`lastBarClosedAt\` de meta içindedir (C2).
- **Veri kalitesi (C1/C3):** \`volume=0\` ve \`O=H=L=C\` yer tutucu barlar gösterge/hacim/skora girmez; meta \`syntheticBarsExcluded\`, \`cleanTailApplied\` taşır. Endekslerde hacim yoksa skorun \`Hacim / Oynaklık\` bileşeni \`null\`, \`dataQuality:"volume_missing"\` olur ve kalan bileşenler yeniden normalize edilir; etiket \`(hacim verisi yok)\` ekler.
- **Skor şeması (signed-components-v2.1):** \`get_scorecard\` geriye dönük uyumlu şema döner: \`{score, total, max:100, label, tone, components:{trend,momentum,position,volume}, parts[…], penalty, confidence}\`. \`total\` ve \`components\` analiz verisi varsa ASLA \`null\` değildir; bileşen içinde hacim gibi dışlanan alan \`pts:null\` ve \`excluded:true\` ile açıklanır.
- **Yıkıcı olmayan çizim yaşam döngüsü (v7.3.0):** \`draw_custom_sketch\` varsayılan \`append:true\` — önceki serbest çizimler SİLİNMEZ, yenileri eklenir; yanıt \`ids\` ve \`newIds\` döner. Eski katmanı temizlemek için açıkça \`replace:true\` (veya \`append:false\`) gönderin. Tek öğe silmek için \`delete_drawings({ids:[...]})\` (ids verilmezse son \`ozel\` katmanı), listesi için \`list_drawings\`, geri almak için \`undo_drawing\`. \`clear_drawings({ids:[...]})\` yalnız verilen id leri siler.
- **Fiyat tutarlılığı (v7.3.0):** \`get_quote\` ve \`get_candles\` AYNI 220 barlık günlük seriden okur; \`price\` son barın kapanışıdır (canlı günlük bar dahil), \`asOf\` = o barın açılış anı, \`lastBarClosedAt\` = kapanış anı, \`live:true|false\`. Kapanmış seriden gelen referans \`closedPrice\`/\`closedAsOf\`/\`closedChangePct\` alanlarındadır; "quote 7 saat bayat" durumu biter. \`scan_bist\` fiyat ve günlük değişim için canlı barı, göstergeler için kapanmış seriyi kullanır.
- **Tam kontrol (v7.9.0):** Ajan, telefon bağlıyken varlık ve zaman dilimini KENDİSİ değiştirir: \`open_asset({symbol, timeframe})\` ve \`set_viewport\` gezinme komutlarıdır — onay kartı açmaz, hiçbir profilde bekletilmez. Uygulamada izin profili **Tam Kontrol (full)** seçiliyse çizim/silme/indikatör/replay gibi mutasyonlar da onay beklemeden uygulanır; yalnızca \`readonly\` ve \`chart_alert\` profillerinde mutasyonlar \`approval_required\` döner. \`open_asset\` \`ok:true\` yalnız istenen dilim gerçekten uygulandıysa döner; \`timeframeApplied:false\` ise \`warnings\` alanını aktarın.
- **Telefon durumu (v7.3.0):** \`get_phone_status\` \`timeframe\` alanı CANLI grafikten okunur; bir zaman dilimi geçişi sürerken \`requestedTimeframe\` hedefi ve \`timeframeSwitching:true\` döner. \`open_asset\` \`ok:true\` yalnız istenen dilim gerçekten uygulandıysa döner.
- **Ham Dashboard (metin, yatırım tavsiyesi değildir):** Uygulamanın skor kartında mevcut sayısal skor korunur; Ham Dashboard yalnız ayrı bir metin özeti olarak gösterilir ve AI bağlamına \`hamOzeti\` alanıyla eklenir. MCP \`get_scorecard\` ve \`get_full_analysis\` yanıtlarında native çıktı \`hamDashboard\` alanında, metin özeti \`hamDashboard.text\` alanındadır. Oranlar belirsiz olduğu için yeni 0–100 dönüşümü veya ağırlıklı puan karışımı yapılmaz; \`scorecard.score\` değişmez.
- **Skor ve Bollinger (B2–B4):** Her skor bileşeni \`[0, max]\` ile sınırlıdır; negatif trend ayrı \`penalty\` olarak raporlanır. \`degisim.mum1\` son kapalı mumun \`degisimYuzde\` ve \`performans.gunluk\` ile aynıdır (\`base:"prevClose"\`, \`barClosedAt\`). Bollinger \`durum\`: konum ≥0.80 \`üst banda yakın\`, 0.60–0.80 \`üst yarı\`, 0.40–0.60 \`orta\`, 0.20–0.40 \`alt yarı\`, ≤0.20 \`alt banda yakın\`.
- **Tutarlı veri (B1):** \`get_full_analysis\`, \`get_scorecard\`, \`get_support_resistance\` ve \`scan_bist\` aynı kapanmış, temizlenmiş 220 mum serisini ve tek zone motorunu (\`supportResistance\`) kullanır; \`zonesFrom\`, \`barsUsed\`, \`asOf\` ve her bölgede \`{side, low, high, touches, zoneId}\` döner. \`draw_layer("destek"|"clean")\` aynı zaman diliminde bu ortak bölge kümesini telefona iletip çizer ve \`data.zones\` olarak birebir doğrular (0,01 TL ve 0 temas tolerans).
- **TEK MOTOR & render teyidi (v7.3.0):** Görünür ikinci çizim katmanı kaldırıldı; her öğe TEK Vela nesnesi + kendi native etiketidir (\`text: {value, color, place: start|middle|end, side: above|below}\`). Böylece **1 öğe = 1 geometri + 1 etiket** ve \`drawn == N\` olur; pan/zoom'da etiket/geometri ayrışması ve +230px etiket ofseti yoktur. Piksel doğrulaması ekran DIŞI (offscreen) Canvas2D'de aynı karede yapılır. Sözleşme: \`ok = (rendered > 0)\` — kısmi başarı başarıdır; \`verified\` yalnız TÜM nesneler doğrulandıysa true olur; \`phoneRenderConfirmed\` yalnız \`ok && rendered > 0\` iken true. \`{ok:false, drawn:8}\` çelişkisi bu sözleşmeyle imkânsızdır. Desen bulunamazsa \`reason:"no_pattern"\` (hata değil). Piksel doğrulaması için \`capture_chart_image\` de kullanılabilir; kare metası \`capturedAt\`, \`frameHash\`, \`deviceClock\`, \`chartClock\`, \`ageMs\`, \`bistOpen\`, \`stale\` taşır.
- **Özel çizim & kanal kuralı (v7.3.0, sıkı doğrulama):** Desteklenen türler \`zone, line, level, arrow, note, path, channel, fib, scenario\`. \`zone\` için **iki farklı fiyat** (2 nokta veya \`low\`/\`high\`) zorunludur ve verilen fiyatlar AYNEN kullanılır (otomatik ±ATR genişletme yalnız TEK fiyat verildiğinde); eksikse \`reason:"zone_needs_two_prices"\` + \`example\` döner. \`labelPosition\` yalnızca \`start|mid|end\` olabilir; başka bir değer (\`left\` dahil) \`reason:"invalid_enum"\` + \`allowed:[start,mid,end]\` ile reddedilir ve geçerliyken Vela \`place\` ile gerçek görsel konum üretir. \`note\` için \`label\` zorunludur (\`reason:"missing_label"\`). \`bar\` yüklenen serideki **mutlak indeks** (0 = en eski bar, N-1 = son bar) ve doğrulama TELEFONUN \`barsAvailable\` değerine göre yapılır; aralık dışı indeks \`reason:"out_of_range"\`, \`code:"bar_out_of_range"\`, \`value\`, \`validRange:[0, N-1]\` döner. \`barsBack\`/\`barsForward\` işareti önemsizdir (mutlak değer; son bardan geri/ileri). \`channel\` için \`from\`/\`to\`/\`through\` zorunludur (\`needs_from_to_through\` + \`example\`). Zaman dilimi alanları hem kanonik (\`15, 60, 240, D, W, M\`) hem kısa yazımı (\`15m, 1h, 4h, 1d, 1w, 1M, 15dk, 1sa\`) kabul eder; geçersiz giriş sessizce "D"ye düşmez, açık hata döner.
- **Katman filtreleri ve plan (P1/E1/E2):** \`draw_layer\` \`symbol\`, \`timeframe\`, \`minTouches\`, \`exclude\` (ör. \`["fibonacci"]\`), \`maxDistancePct\` kabul eder. \`plan\` katmanı en az 60 mumda yönlü (long/short) örnek giriş-stop-hedef kutusu çizer ve görünür alana sıkıştırır; yetersiz veride \`no_pattern\` döner. Destek/direnç katmanı %40'tan fazla örtüşen bantları TEK kutuya birleştirir (E2) ve her bant tek native etiket taşır (anlamsız "Not" yazıları kaldırıldı); trend çizgisi kanal sınırıyla aynıysa çift çizilmez.
- **Sürüm 7.4.0 (build 12, şema 2026-12-25.v4) — anlam sözlüğü:** \`barsAvailable\` üç farklı anlamda kullanılıyordu; artık her anlam ayrı alan: \`seriesLength\` (bulutun çektiği bar sayısı), \`returned\` (yanıtta dönen bar sayısı), \`indicatorBars\`/\`barCount\` (göstergelere giren temiz bar), \`loadedBars\` (telefonun yüklediği bar; bulutta \`null\`). \`barsAvailable\` = \`seriesLength\` ile aynıdır ve \`barsAvailableMeaning:\"seriesLength\"\` ile etiketlenir; seri sınırları \`series:{source,barIndexBase:\"cloud\",barsAvailable,returned,firstBarTime,lastBarTime}\` içindedir. Telefonun bar indeksi (0 = ekrandaki en eski bar) bulut indeksinden FARKLIDIR; \`bar\` alanına her zaman telefon \`barsAvailable\` değerine göre karar verin.
- **Bar zamanı & kapanış (BOR-05/18):** BIST günlük barları Yahoo'da 09:30 TRT (06:30Z) damgalıdır. \`asOf\` = son barın AÇILIŞ damgasıdır (\`asOfConvention:\"bar_open\"\`); gerçek kapanış anı \`lastBarClosedAt\`/\`barClosedAt\` alanındadır ve günlük BIST barı için **18:10 TRT'dir** (\`time+24s\` DEĞİL). Kapanış kestirimi \`barCloseEstimated:true\` ile işaretlenir; henüz kapanmamış bir barın kapanış anı istenirse \`barCloseInFuture:true\` + \`warning:\"live_bar_close_in_future\"\` döner, \`closesInMs\` kalan süreyi verir. \`degisim.barClosedAt\` meta \`lastBarClosedAt\` ile birebir aynı kaynaktan gelir.
- **Skor modeli ve kırılımı (BOR-16/17):** \`score = min(cap, 50 + Σparts − penalty)\`; \`Σparts\` en fazla 57, negatif trend ayrı \`penalty\` olarak düşülür. \`cap\` = hacim teyidi varsa 100, yoksa **85** (\`capReason:\"volume_unconfirmed\"\`). Bu yüzden 6 hisse 85'te eşitlenebilir; eşitlik artık \`scan_bist.tieGroup\` ile açıkça raporlanır. Her yanıt \`scoreBreakdown{baseline,parts,penalty,scaledParts,raw,cap,capped,capReason,formula,maxParts,volumeConfirmed}\` taşır; \`scoringProfile:\"full-v2\"\`, geriye dönük uyum için \`legacyProfile:\"full-v1\"\`.
- **Destek/direnç bölgeleri (BOR-15/33):** \`zoneId\` zaman dilimi önekini taşır (\`15-D-31375-31679\`, \`60-R-...\`, \`D-...\`) — aynı bölge farklı dilimde karışmaz. Bölge genişliği ATR tabanlı sınırla kırpılır: \`widthAtr ≤ 1,2×ATR\`; kırpıldıysa \`lowConfidenceZone:true\` ve ham sınırlar \`originalLow\`/\`originalHigh\` alanlarında döner. Trend bandı fiyatın %0,15'inden darsa \`trendBand.gecerli:false\` döner (anlamsız mikro bant çizilmez). \`islemSenaryosu\` artık \`yon\`, \`riskOdulHedef\`, \`invalidation\`, \`illustrative:true\` alanlarını taşır (yatırım tavsiyesi değildir).
- **Timeframe sözleşmesi (BOR-01):** Kanonik değerler \`1,5,15,30,60,120,240,D,W,M\`; kısa yazımlar (\`15m,1h,4h,1d,1w,1M,15dk,1sa\`) normalize edilir. Tanınmayan değer SESSİZCE "D"ye düşmez: \`{ok:false, reason:\"invalid_enum\", code:\"invalid_timeframe\", field:\"timeframe\", value, allowed:[…]}\` döner. \`timeframeRequested\` alanı normalize öncesi ham girdiyi taşır.
- **scan_bist sözleşmesi (BOR-02/03/31/43):** \`universe\` yalnız \`bist30\` veya \`bist50\` (başka değer \`reason:\"invalid_enum\", code:\"invalid_universe\", allowed:[…]\`), \`preset\` yalnız \`all|gainers|losers|volume|score|oversold|overbought|ema|squeeze\`. Filtreler \`SCAN_FILTER_BOUNDS\` ile kelepçelenir ve \`warnings\` içinde \`filter_out_of_range: … 100 uygulandı.\` biçiminde raporlanır. Yanıt: \`{universe, timeframe, preset, presetConfig, filterBounds, filtersApplied, breadth:{scanned,matched,advancers,decliners,avgScore}, matched, returned, rows:[{rank,code,name,price,changePct,score,scoreBreakdown,rsi,volumeRatio,trend,squeeze,zoneId,closesInMs,barCloseEstimated}], tieGroup:{score,codes}, warnings}\`. Aynı seriyi \`get_candles\`/\`get_full_analysis\` ile karşılaştırmadan önce \`timeframe\` alanını kontrol edin; \`scan_bist\` zaman dilimi verilmezse \`D\` kullanır ve yanıtta bunu yazar. Ön ayar eşikleri: \`oversoldRsi 30\`, \`overboughtRsi 70\`, \`volumeRatio 1.5\`, \`score 65\`, \`squeezeWidthPct 9\`; \`gainers\` >0, \`losers\` <0.
- **Özel çizim: tür bazlı ÇALIŞAN örnekler (BOR-06…BOR-10/25).** Her örnek \`draw_custom_sketch\` gövdesidir; \`items\` dizisine kopyalayın. Fiyatları güncel analizden alın; bar indeksleri telefon serisine göredir.
  - \`zone\`: \`{\"kind\":\"zone\",\"points\":[{\"bar\":180,\"price\":300},{\"bar\":182,\"price\":312}],\"label\":\"OB\"}\` → iki farklı fiyat zorunlu; tek fiyat \`zone_needs_two_prices\`.
  - \`line\`: \`{\"kind\":\"line\",\"points\":[{\"bar\":170,\"price\":290},{\"bar\":190,\"price\":320}],\"color\":\"#3b82f6\"}\`
  - \`level\`: \`{\"kind\":\"level\",\"points\":[{\"bar\":195,\"price\":305}],\"label\":\"Destek\"}\` (etiket ≤40 karakter)
  - \`arrow\`: \`{\"kind\":\"arrow\",\"points\":[{\"bar\":185,\"price\":310},{\"bar\":205,\"price\":340}],\"color\":\"#10b981\",\"dashed\":true,\"labelPosition\":\"end\",\"probability\":0.25}\`
  - \`channel\`: \`{\"kind\":\"channel\",\"from\":{\"bar\":150,\"price\":280},\"to\":{\"bar\":200,\"price\":330},\"through\":{\"bar\":175,\"price\":292}}\`
  - \`fib\`: \`{\"kind\":\"fib\",\"from\":{\"bar\":160,\"price\":340},\"to\":{\"bar\":200,\"price\":290},"ratios\":[0.382,0.5,0.618]}\`
  - \`note\`: \`{\"kind\":\"note\",\"points\":[{\"bar\":190,\"price\":315}],\"label\":\"Hacim teyidi zayıf\"}\`
  - \`path\`: \`{\"kind\":\"path\",\"points\":[{\"bar\":170,\"price\":300},{\"bar\":180,\"price\":315},{\"bar\":195,\"price\":305}]}\`
  - \`scenario\`: \`{\"kind\":\"scenario\",\"yon\":\"long\",\"entry\":305,\"stop\":296,\"target\":325,\"illustrative\":true}\` (üç kutu şablonu; \`invalidation\` opsiyonel)
- **Görsel koordinat tavsiyesi (BOR-36…BOR-42):** Mümkünse zaman tabanlı koordinat kullanın (\`{\"time\":\"2026-12-24T07:30:00Z\",\"price\":305}\`); bar indeksi yalnız telefon serisi yüklendikten SONRA anlamlıdır ve pan/zoom'da kayar. Etiketler ≤40 karakter, tek satır; renk seçimi \`color\` ile verilir (varsayılan palet: destek \`#16a34a\`, direnç \`#dc2626\`, nötr \`#3b82f6\`). Çizim sonrası \`capture_chart_image\` ile doğrulayın: kare metası \`viewport\` (görünür bar/fiyat aralığı), \`ageMs\`, \`ageThresholdMs\`, \`stale\`, \`staleReason\` (\`device_clock_skew|chart_bar_too_old|bar_age_exceeded|age_exceeded\`), \`delayed\` taşır. **\`stale:false\` tek başına "taze" demek değildir**: yaş eşiği seans durumuna ve zaman dilimine göre hesaplanır; \`ageMs > ageThresholdMs\` ise \`stale:true\` döner (BOR-22).
- **Temiz ön ayar:** \`draw_layer({"layer":"clean"})\` → \`destek + bosluk + orderblock + fibonacci\` katmanlarını tek seferde çizer; \`clipToViewport: true\` (varsayılan) eksen patlamasını önler.

- **v7.6 — Göz, görünüm, replay, indikatör ve Pine (özgürlük paketi):**
  - \`get_chart_state\`: görünür aralığı (bar indeksi + zaman), son barı, **replay durumunu** (aktif mi, imleç barı/zamanı, sınırlar), açık indikatörleri ve Pine scriptlerini (kaynak: \`agent|user\`) okur. Ekran görüntüsünden ucuzdur; görüntüden önce bunu çağırın.
  - \`set_viewport\` \`{lastN | fromBar/toBar | fromTime/toTime | preset}\` ile görünen aralığı ayarlar; \`capture_chart_image{size:"thumb", applyViewport:{...}}\` küçük boy ve "önce aralığa git, sonra çek" destekler.
  - \`manage_replay{action:"start|step|play|pause|stop|state"}\`: grafiği geçmişe sarıp mumları tek tek açar. Replay sürerken canlı akış durur; \`stop\` tam geçmişi ve canlı akışı geri getirir. **Otomatik süre sınırı yoktur — işiniz bitince \`stop\` etmeniz gerekir**; \`get_chart_state.replay\` durumunuzu her an gösterir. İndikatörler replay barlarını canlı gibi görür.
  - \`manage_indicators{action:"list|add|remove|set_visible|set_inputs"}\`: native indikatör ekler/kaldırır/gizler/girdisini değiştirir. **Kullanıcının indikatörüne dokunamazsınız** (\`remove\` \`forbidden_source\` ile reddedilir); yalnız \`source:"agent"\` olanlara işlem yapabilirsiniz. Native indikatörlerin sayı değeri okunamaz; sayı için \`get_indicator_series\` çağırın.
  - \`run_pine{code, capture=true, seriesKeys?}\`: Pine Script'inizi grafikte koşturur. Başarıda \`plots\` (son değerler), \`vars\` (kendi değişkenleriniz) ve strateji ise \`strategy{trades, wins, losses, netPnl, profitFactor, maxDrawdown, sampleTrades}\` döner; görüntü de eklenir. Hata olursa script grafikten temizlenir ve \`{code:"pine_failed", error}\` döner — kodu düzeltip tekrar çağırın. Aynı anda tek koşum çalışır (\`pine_busy\`). Scriptler kaynak \`agent\` olarak saklanır ama uygulama açılışında kendiliğinden koşmaz; kullanıcı İndikatörler sayfasında "Ajan" rozetiyle görür ve toplu temizleyebilir. \`get_pine_output{scriptId, seriesKey?, tail?, trades?}\` çıktıyı sonradan okur.
- **Üç test yöntemi — "bu indikatör/strateji geçmişte ne kadar çalıştı?"**
  - **(A) Pine strateji backtest'i:** \`run_pine\` ile \`strategy()\` scripti koşun; \`strategy\` özetindeki trades/win/loss/netPnL/profitFactor/maxDrawdown yanıtı verir. İndikatör scriptinde \`plots/vars/series\` çıktılarını \`run_pine\` (veya \`get_pine_output\`) ile okuyun.
  - **(B) Replay ile adım adım izleme:** \`manage_replay{action:"start", fromBar:N}\` → \`step\` ile tek tek ilerleyin; her adımda \`get_chart_state\` (indikatörler o ana kadar hesaplanır) ve gerekirse \`capture_chart_image{size:"thumb"}\` ile bakın. Bitince \`manage_replay{action:"stop"}\`.
  - **(C) Bulut sinyal testi:** \`test_signal{symbol, rule, horizonBars, direction, limit}\` — \`rule\` hazır şablon (\`ema_cross_up\`, \`rsi_oversold_bounce\`, \`rsi_overbought_fade\`, \`macd_cross_up\`, \`bb_breakout_up\`, \`bb_breakdown\`, \`close_above_ema200\` vb.) veya güvenli ifade dili: değişkenler (\`close, ema20/50/200, sma20/50, rsi14, macd, macdSignal, macdHist, bbUpper/bbMid/bbLower, atr14, volume\`) + karşılaştırma + \`cross(a,b)\` / \`crossDown(a,b)\` + \`AND/OR/NOT\` (eval yoktur). Yanıt: \`trades, winRatePct, avgReturnPct, medianReturnPct, profitFactor, bestPct, worstPct, avgMfePct, avgMaePct, samples[]\`.
- **Derin veri + geçmişte analiz (v7.6):** \`get_candles\` artık \`{from, to, limit≤2500}\` pencere çeker (günlükte ~10 yıl; Yahoo sınırları: 15/30dk son 59 gün, 60dk+ 729 gün — kırpılırsa \`windowClamped:true\`). Analiz araçları \`asOfBar\` / \`asOfTime\` alır: motor yalnız o ana kadarki temiz barları görür (**look-ahead yok**), yanıt \`meta.asOfApplied/asOfBarIndex\` taşır ve \`citation.asOf\` kesilen son bardır.
- **Ölçüm ve kesişim (v7.6):** \`measure{from,to}\` → \`{distancePct, barsBetween, direction, atrMultiple,...}\`. \`get_confluence{timeframes}\` → zaman dilimleri arası çakışan bölgeler (\`zoneId\`leriyle) + skor uyumu; hesaplayıcıdır, yorum sizindir. Sketch'te iki yeni tür: \`measure\` (iki nokta; % ve bar etiketi telefonda otomatik hesaplanır) ve \`highlight\` (aralık vurgulanır).
`;
}

export function buildLlmsFull(origin) {
  const base = origin || 'https://borsam-mcp.workers.dev';
  return `${buildLlmsTxt(origin)}
## MCP Başlangıç Örneği (curl)
\`\`\`bash
curl -X POST ${base}/mcp \\
  -H "Authorization: Bearer <TOKEN>" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
\`\`\`

## MCP Araç Çağrısı Örneği (THYAO Tam Analiz)
\`\`\`bash
curl -X POST ${base}/mcp \\
  -H "Authorization: Bearer <TOKEN>" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_full_analysis","arguments":{"symbol":"THYAO","timeframe":"D"}}}'
\`\`\`

## v7.5.0 Ajan Sözleşmesi — çalışan örnekler
\`\`\`bash
# 1) Sözleşmeyi bir kez oku (araç maliyeti, bütçe, hata kodları, yasaklar)
curl -s ${base}/contract.json | head -60

# 2) Sayı uydurmadan önce verinin güvenilirliğini denetle
curl -s -X POST ${base}/mcp -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_data_health","arguments":{"symbol":"THYAO","timeframe":"D"}}}'

# 3) Aynı çağrıyı 2 sn içinde tekrarlamak yeni iş üretmez (meta.deduplicated:true)
curl -s -X POST ${base}/mcp -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_full_analysis","arguments":{"symbol":"THYAO"}}}'

# 4) İş bitince denetim izi
curl -s -X POST ${base}/mcp -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_session_digest","arguments":{}}}'
\`\`\`

**Yanıt zarfı (her araç):** \`{ok, data, meta, warnings, error, errorInfo?, structuredContent?}\`.
MCP 2025-06-18 istemcileri için her çağrı sonucu \`structuredContent\` alanında AYNI zarfı taşır;
\`tools/list\` her araçta \`title\`, \`annotations\` (\`readOnlyHint\`/\`destructiveHint\`/\`idempotentHint\`/\`openWorldHint\`) ve \`outputSchema\` döner.

**Guardrail örnekleri:**
- \`meta.deduplicated:true, dedupeReason:"recent_identical_call"\` → önceki sonucu kullan, yeni istek atma.
- \`{ok:false, code:"agent_loop_detected", stopRepeat:true}\` → aynı hatalı çağrı 3 kez tekrarlandı; argümanı değiştir veya dur.
- \`{ok:false, code:"budget_exceeded", errorInfo:{retryAfterMs:41234}}\` → bekle; \`meta.budget.remaining\` kalanı gösterir.
- \`get_data_health.reliability.level === "low"\` → sayısal yorum yapma, \`caveats[]\` aktar.

## Sade REST Uçları (Token ile)
- GET ${base}/api/search?q=THYAO
- GET ${base}/api/status
- GET ${base}/api/quote/THYAO
- GET ${base}/api/candles/THYAO?tf=D&limit=80
- GET ${base}/api/analyze/THYAO?tf=D
- GET ${base}/api/scan/bist30?preset=oversold&minScore=50&limit=10&tf=D
- GET ${base}/api/scan/bist50?preset=volume&tf=60&universe=bist50
- POST ${base}/api/phone/command  body: {"method":"draw_layer","params":{"layer":"destek","symbol":"THYAO"}}

REST /api/scan/* ve /api/phone/command ile araç tabanlı borsam://bist30 ve borsam://watchlist resource okumaları, MCP runTool akışının aynı bütçe/dedupe/döngü guard'larından ve ortak ok/data/meta/warnings/error zarfından geçer. Telefon komut ucu ve watchlist resource'u yalnız tam token + MCP telefon grubu araçlarını kabul eder; ham Relay metot/timeout passthrough'u yoktur. capture_chart_image JPEG/base64 alanlarını REST'te images[] içinde de taşır. Async onay yanıtı status:"approval_required" ve proposalId ile döner; kalıcı çizim yapılmış gibi sayılmaz.

## MCP İstek Örneği (açık User-Agent ile)
\`\`\`bash
curl -X POST ${base}/mcp \\
  -H "User-Agent: curl/8.5.0" \\
  -H "Authorization: Bearer <TOKEN>" \\
  -H "Accept: application/json, text/event-stream" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"draw_layer","arguments":{"layer":"clean","symbol":"THYAO"}}}'
\`\`\`

## Önerilen Ajan İş Akışları
1. **Tam Hisse Analizi:** \`get_full_analysis\` -> \`get_phone_status\` -> (ön plandaysa) \`open_asset\` -> \`draw_layer\` ("clean" veya "destek", "yapi", "plan") -> \`capture_chart_image\` -> Türkçe yorum.
2. **BIST Fırsat Taraması:** \`scan_bist(universe="bist50", preset="all")\` -> RSI/hacim/skor kombinasyonu -> en iyi 5 adayın \`get_full_analysis\` detayı -> gerekçe, destek/direnç, risk notu.
3. **Görünümü ayarla ve yakından bak (v7.6):** \`open_asset\` -> \`get_chart_state\` (görünür aralık + indikatörler) -> \`set_viewport{lastN:60}\` -> \`capture_chart_image{size:"thumb"}\`. Kesişim için \`get_confluence{symbol, timeframes:["D","60","15"]}\`.
4. **İndikatörü geçmişte test et — (A) Pine strateji:** \`run_pine{code:"stratejikodunuz...", capture:true}\` -> \`strategy{trades, wins, losses, netPnl, profitFactor, maxDrawdown}\` özetini okuyun; hata dönerse kodu düzeltip tekrar çağırın.
5. **İndikatörü geçmişte test et — (B) Replay adım adım:** \`manage_replay{action:"start", fromBar:300}\` -> döngü: \`step\` + \`get_chart_state\` (indikatörler o anı hesaplar) -> bitince \`manage_replay{action:"stop"}\`.
6. **İndikatörü geçmişte test et — (C) Bulut sinyal testi:** \`test_signal{symbol:"THYAO", rule:"cross(rsi14, 30) AND close > ema50", horizonBars:10, limit:2000}\` -> win%/ortalama getiri/profitFactor/MFE-MAE raporu. Telefonsuz çalışır.
7. **Geçmiş anda analiz:** \`get_full_analysis{symbol:"THYAO", asOfTime:"2025-06-01"}\` — sayılar yalnız o ana kadarki barlarla hesaplanır; \`meta.asOfApplied:true\` ve citation asOf kesim noktasıdır.
`;
}

/**
 * v7.5.0: dışarıdaki bir ajanın tek HTTP isteğiyle alabileceği "skill" paketi.
 * MCP yürütme katmanı olarak kalır; bu belge ne zaman/nasıl kullanılacağını ve
 * güven protokolünü (S1–S6) taşır. Yeni yetki vermez: mevcut uçların özetidir.
 */
export function buildSkillMd(origin) {
  const base = origin || 'https://borsam-mcp.workers.dev';
  const steps = TRUST_PROTOCOL.steps.map((st) => `- **${st.id}** — ${st.rule}`).join('\n');
  return `# Skill: borsam-teknik-analiz (v${WORKER_VERSION} · şema ${SCHEMA_VERSION})

> BIST/emtia/döviz için teknik analiz, tarama ve telefon grafiğine çizim. Sayı üretmez,
> var olan analiz motorunun çıktısını kanıtıyla sunar.

## Ne zaman kullanılır
- Kullanıcı bir BIST hissesi/endeksi/emtia/döviz için teknik yorum, destek-direnç, formasyon,
  fibonacci, piyasa yapısı ya da "hangi hisseler öne çıkıyor" taraması istediğinde.
- Kullanıcının telefonunda Borsam açık ve grafik çizimi/ekran görüntüsü isteniyorsa (telefon köprüsü).

## Ne zaman kullanılmaz
- Yatırım tavsiyesi, al/sat sinyali, garanti getiri beklendiğinde (sistem bunu üretmez).
- Haber/temel analiz, portföy takibi veya borsa dışı veri gerektiğinde.

## Bağlantı
- MCP: POST ${base}/mcp · header \`Authorization: Bearer <MCP_TOKEN>\` (JSON-RPC 2.0)
- Sözleşme (makine-okunur): GET ${base}/contract.json · Kılavuz: GET ${base}/llms-full.txt
- Sağlık/sürüm: GET ${base}/health · Sürüm geçmişi: GET ${base}/changelog

## Güven protokolü (zorunlu, sözleşme: ${TRUST_PROTOCOL.version})
${steps}

İlke: **bir sinyal, ölçtüğünden daha güçlü bir hüküm bildirmez.**
Analiz sayıları **sembol + zaman dilimi + asOf** ile anılır (\`meta.claim.citation\`); asOf yoksa
iddia "zamansız" sayılır (\`missing_asof\`) ve aktarılmamalıdır.
Çizim (\`draw_layer\`, \`draw_custom_sketch\`) ve ekran görüntüsü (\`capture_chart_image\`) sunumdur:
\`verified: true\` yalnızca "nesne ekrana çizildi" demektir; seviyenin doğruluğunu **ölçmez**.
Çizimler sembol + zaman dilimine özeldir; 15dk çizimi günlük grafik için kanıt sayılmaz.

Çizim yanıtı **kaç nesnenin gerçekten göründüğünü** söyler (\`render.status\`):
\`complete\` (hepsi) · \`rendered\` (ekranda, tek tek doğrulanmadı) · \`partial\` (bir kısmı) ·
\`empty\` (hiçbiri) · \`cached\` (yeni çizim yapılmadı, \`meta.newDraw: false\`).
\`partial\`/\`empty\`/\`cached\` iken "tamamı çizildi" denmez; \`empty\` ise kullanıcıya
çizilemediği söylenir. Fiyat yanıtları da atıf taşır: \`claim.citation.symbol\` + \`asOf\`
(zaman dilimi uygulanmıyorsa \`notApplicable: ["timeframe"]\`).
Oturum defteri (çağrı sayısı, bütçe) Worker isolate belleğindedir: \`ledger.persistent: false\`.
Boş \`get_session_digest\` "hiç çağrı yapılmadı" demek değildir.

## Tarifler
1. **Tek hisse incelemesi**
   \`search_assets\` → \`get_quote\` → \`get_full_analysis\` → (istenirse) \`get_support_resistance\`
   → telefon bağlıysa \`get_phone_status\` → \`open_asset\` → \`draw_layer\` → \`capture_chart_image\`
   → özet: skor, seviyeler (asOf ile), risk notu, "çizim sunumdur" bilgisi.
2. **Fırsat taraması**
   \`scan_bist(universe="bist50", preset="all")\` → skor/RSI/hacimle süz → ilk 5 aday için
   \`get_full_analysis\` → gerekçeli liste. Dakikada 1-2 tarama yeterli (bütçe).
3. **Grafik sunumu (telefon)**
   \`get_phone_status\` → bağlı değilse kullanıcıyı yönlendir → \`open_asset(symbol, timeframe)\`
   → \`draw_layer("destek"|"yapi"|"plan")\` → \`list_drawings\` ile teyit → \`capture_chart_image\`.
   Aynı kareyi tekrar almayın: \`redundant: true\` yeni kanıt değildir.
4. **İndikatör/strateji testi — üç yöntem (v7.6)**
   (A) \`run_pine\` ile strateji koş → \`strategy\` özeti (trades, win%, profitFactor). (B) \`manage_replay\`
   \`start/step/stop\` ile geçmişi adım adım izle (\`get_chart_state\` her adımda durum verir; bitince \`stop\`).
   (C) \`test_signal\` ile bulutta şablon/ifade kuralını derin veride test et (win%, getiri, MFE/MAE).
   Görünüm için \`get_chart_state\` + \`set_viewport\`; sayı serisi için \`get_indicator_series\`.

## Araç grupları (40)
- Analiz: search_assets, get_market_status, get_quote, get_candles, get_full_analysis, get_scorecard,
  get_support_resistance, get_structure, get_fvg, get_order_blocks, get_patterns, get_fibonacci,
  get_trendlines, scan_bist, test_signal, get_indicator_series, measure, get_confluence
- Ajan/denetim: get_data_health, get_session_digest, get_agent_contract
- Telefon/grafik: get_phone_status, open_asset, draw_layer, draw_custom_sketch, list_drawings,
  delete_drawings, undo_drawing, clear_drawings, capture_chart_image,
  get_chart_state, set_viewport, manage_replay, manage_indicators, run_pine, get_pine_output
- Kişisel: get_watchlist, toggle_watchlist, manage_alerts

## Limitler
- Dakikalık bütçe (maliyet birimi): okuma ${AGENT_LIMITS.readCostPerMinute} · telefon ${AGENT_LIMITS.phoneCostPerMinute} · tarama ${AGENT_LIMITS.scanCostPerMinute}
- Aynı araç+girdi ${AGENT_LIMITS.readReuseMs} ms içinde tekrar çalışmaz (meta.deduplicated).
- Telefonu değiştiren komutlar ${AGENT_LIMITS.mutationCooldownMs} ms cooldown.
- Aynı hatalı çağrı ${AGENT_LIMITS.failureLoopThreshold} kez → agent_loop_detected + stopRepeat.

## Çıktı sözleşmesi
Her yanıt: \`ok\`, \`data\`, \`meta\`, \`warnings\`, \`error\`. \`meta.claim\` bu yanıtın hangi iddiayı
taşıyabildiğini söyler (canSay / cannotSay); \`meta.transparency.adviceGiven\` daima \`false\`.
Uygulama sürümü: ${APP_VERSION} (build ${APP_BUILD}).
`;
}
export function buildOpenApi(origin) {
  const base = origin || 'https://borsam-mcp.workers.dev';
  return {
    openapi: '3.1.0',
    info: {
      title: 'Borsam v7 Hybrid MCP & REST API',
      version: WORKER_VERSION,
      description: 'BIST 30/50 tarayıcı, teknik analiz motoru ve Android telefon grafik köprüsü.',
    },
    servers: [{ url: base }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/health': { get: { summary: 'Sağlık, sürüm, ajan sözleşmesi ve telefon bağlantı durumu', security: [], responses: { 200: { description: 'OK' } } } },
      '/contract.json': { get: { summary: 'Makine-okur ajan sözleşmesi (bütçe, dedupe, hata kodları, yasaklar)', security: [], responses: { 200: { description: 'Sözleşme JSON' } } } },
      '/llms.txt': { get: { summary: 'AI ajanlar için kısa giriş kılavuzu', security: [], responses: { 200: { description: 'text/plain' } } } },
      '/llms-full.txt': { get: { summary: 'AI ajanlar için tam kılavuz', security: [], responses: { 200: { description: 'text/markdown' } } } },
      '/skill.md': { get: { summary: 'HTTP ile istenebilen skill paketi (ne zaman kullanılır + güven protokolü + tarifler)', security: [], responses: { 200: { description: 'text/markdown' } } } },
      '/changelog': { get: { summary: 'Sürüm geçmişi', security: [], responses: { 200: { description: 'JSON' } } } },
      '/mcp': { post: { summary: 'MCP Streamable HTTP JSON-RPC 2.0 uç noktası', responses: { 200: { description: 'JSON-RPC yanıtı' } } } },
      '/api/search': { get: { summary: '630+ varlıkta arama', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Sonuç listesi' } } } },
      '/api/status': { get: { summary: 'BIST seans + telefon durumu', responses: { 200: { description: 'Durum JSON' } } } },
      '/api/quote/{code}': { get: { summary: 'Anlık gecikmeli fiyat', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Fiyat JSON' } } } },
      '/api/candles/{code}': { get: { summary: 'OHLCV mumlar', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }, { name: 'tf', in: 'query', schema: { type: 'string', default: 'D' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 80 } }], responses: { 200: { description: 'Mum listesi' } } } },
      '/api/analyze/{code}': { get: { summary: 'Tam teknik analiz', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }, { name: 'tf', in: 'query', schema: { type: 'string', default: 'D' } }], responses: { 200: { description: 'Analiz JSON' } } } },
      '/api/scan/{universe}': { get: { summary: 'BIST 30 / BIST 50 tarayıcı (runTool bütçe + dedupe + ortak zarf)', parameters: [{ name: 'universe', in: 'path', required: true, schema: { type: 'string', enum: ['bist30', 'bist50'] } }, { name: 'preset', in: 'query', schema: { type: 'string', default: 'all' } }], responses: { 200: { description: 'Tarama JSON + meta.budget/dedupe' }, 400: { description: 'Ortak hata taksonomisi' } } } },
      '/api/phone/command': { post: { summary: 'Yalnız MCP telefon grubu komutlarını full token ile Relay’e gönder (runTool guard’ları)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['method'], properties: { method: { type: 'string' }, params: { type: 'object' } } } } } }, responses: { 200: { description: 'Ortak zarf; proposal veya images[] içerebilir' }, 400: { description: 'Geçersiz/izinsiz komut' }, 403: { description: 'Full token gerekir' } } } },
      '/api/tv/quote/{code}': { get: { summary: 'TradingView kotası (TV tarayıcı API; gram altında ons × kur)', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'TV kota JSON' }, 502: { description: 'TV kotası alınamadı' } } } },
      '/api/tv/candles/{code}': { get: { summary: 'TradingView mumları (env TV_CHARTDATA_URL tanımlıysa; ETag destekli)', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }, { name: 'tf', in: 'query', schema: { type: 'string', default: 'D' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 80 } }], responses: { 200: { description: 'TV mum listesi' }, 503: { description: 'TV beslemesi yapılandırılmadı (tv_not_configured)' } } } },
      '/api/user-state': { get: { summary: 'Kullanıcı durumu yedeğini okur (her rol)', responses: { 200: { description: 'Yedek JSON' } } }, put: { summary: 'Kullanıcı durumu yedeğini yazar (yalnız tam MCP_TOKEN)', responses: { 200: { description: 'Kayıt onayı' }, 403: { description: 'Tam token gerekir' } } } },
      '/api/alarms/events': { get: { summary: 'Kaçırılmış alarm olayları (uygulama kapalıyken tetiklenenler)', responses: { 200: { description: 'Olay listesi' } } } },
      '/api/alarms/ack': { post: { summary: 'Kaçırılmış alarm olaylarını görüldü işaretler (yalnız tam token)', responses: { 200: { description: 'Onay' }, 403: { description: 'Tam token gerekir' } } } },
    },
  };
}

export function buildGuideHtml(origin) {
  const base = origin || 'https://borsam-mcp.workers.dev';
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Borsam v7 MCP Kullanım Kılavuzu</title>
<style>
  body{font-family:system-ui,-apple-system,sans-serif;background:#080a0f;color:#eef1f6;margin:0;padding:24px;line-height:1.55;max-width:860px;margin-inline:auto}
  h1{font-size:26px;margin:0 0 6px} .sub{color:#9ca3b5;margin:0 0 20px}
  .card{background:#111520;border:1px solid #22283a;border-radius:14px;padding:16px 18px;margin-bottom:14px}
  code,pre{background:#191f30;border-radius:8px;font-family:ui-monospace,monospace;font-size:13px}
  code{padding:2px 6px} pre{padding:12px;overflow:auto}
  a{color:#818cf8} .pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:#1e293b;color:#38bdf8;margin-right:6px}
</style></head><body>
<h1>Borsam v7 Hibrit MCP Sistemi <span class="pill">v${WORKER_VERSION}</span></h1>
<p class="sub">Bulut 7/24 Teknik Analiz + BIST 30/50 Tarama + Android Telefon Canlı Grafik Köprüsü (Uygulama v${APP_VERSION} · Derleme ${APP_BUILD})</p>
<div class="card"><span class="pill">HIZLI LİNKLER</span>
<p><a href="/health">/health</a> · <a href="/llms.txt">/llms.txt</a> · <a href="/llms-full.txt">/llms-full.txt</a> · <a href="/openapi.json">/openapi.json</a> · <a href="/contract.json">/contract.json</a></p>
<p>MCP Ucu: <code>POST ${esc(base)}/mcp</code><br>Telefon Köprüsü: <code>wss://${esc(base.replace(/^https?:\/\//, ''))}/ws/phone</code></p></div>
<div class="card"><h2>Claude / Cursor / MCP İstemci Ayarı</h2>
<pre>${esc(JSON.stringify({ mcpServers: { borsam: { type: 'http', url: `${base}/mcp`, headers: { Authorization: 'Bearer <MCP_TOKEN>' } } } }, null, 2))}</pre></div>
<div class="card"><h2>Tam Kılavuz (Markdown)</h2><pre>${esc(buildLlmsFull(base))}</pre></div>
<p class="sub">Veriler Yahoo Finance kaynaklı gecikmeli verilerdir. Yatırım tavsiyesi değildir.</p>
</body></html>`;
}
