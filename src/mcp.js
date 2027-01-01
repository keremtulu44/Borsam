// Borsam v7 MCP Streamable HTTP (JSON-RPC 2.0) motoru.
// 40 araç (Bulut: piyasa + teknik analiz + BIST tarayıcı, Telefon: çizim + ekran görüntüsü + takip/alarm + proposal durumu)
// + 4 Resource + 2 Prompt.
import {
  getBars, getQuote, searchAssets, scanBist, ANALYSIS_LIMIT, normTf, resolveTf,
  closedBars, seriesMeta, barCloseAt, barCloseEstimate, spanFromTf, barsCapFor,
  validateScanRequest, SCAN_PRESETS, PRESET_CONFIG, SCAN_FILTER_BOUNDS,
} from './market.js';
import {
  buildSeries, runSignalTest, measureMove as signalMeasureMove, confluenceClusters,
  divergenceOf, SIGNAL_VARIABLES, SIGNAL_TEMPLATES,
} from './lib/signal.js';
import {
  facts, supportResistance, zoneSet, trendLines, channel, fibonacci,
  structure, patterns, fairValueGaps, orderBlocks, round, cleanTail, isSyntheticBar, tradePlan, barSpanMs,
} from './lib/analysis.js';
import { scorecard } from './lib/scorecard.js';
import { hamScorecard, hamScorecardTextFromResult } from './lib/ham-score.js';
import { bistStatus, computeFreshness } from './lib/market-status.js';
import { buildLlmsFull } from './guide.js';
import { okEnvelope, failEnvelope } from './lib/envelope.js';
import {
  AGENT_LIMITS, CONTRACT_VERSION, agentContract, annotationsFor, budgetSnapshot, decorateTools,
  errorContract, planToolCall, recordToolCall, rememberResult, sessionDigest, toolCost, transparencyOf,
  claimPolicyFor, analysisSeen, frameSeen, tfScopeOf, TRUST_PROTOCOL, symbolKey, timeframeKey,
} from './lib/agent.js';
import { APP_VERSION, WORKER_VERSION, APP_BUILD, SCHEMA_VERSION, MIN_COMPAT_APP_VERSION, CHANGELOG, versionInfo } from './lib/version.js';
import {
  canonicalProposalPayload, isProposalStatusPayload, PROPOSAL_STATUSES,
} from '../shared/approval-contract.js';

export const MCP_TOOLS = [
  // ---------- Piyasa (Bulut 7/24) ----------
  {
    name: 'search_assets',
    description: '630+ BIST hissesi, gram/ons altın, gümüş, USD/TRY, EUR/TRY içinde kod veya ada göre arama yapar.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Arama metni (ör. THYAO, banka, altın, dolar)' },
        limit: { type: 'integer', minimum: 1, maximum: 60, default: 15 },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_market_status',
    description: 'BIST seans durumunu (açık/kapalı/açılış öncesi), sürüm bilgilerini ve bağlı telefon köprüsü durumunu döndürür.',
    group: 'cloud',
    mutating: false,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_quote',
    description: 'Bir varlığın güncel fiyat, günlük değişim %, gün içi en yüksek/düşük ve hacim bilgisini getirir.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string', description: 'Ör: THYAO, BIST:AKBNK, GRAMALTIN, USDTRY' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_candles',
    description: 'Belirli zaman dilimi için OHLCV mum verilerini döndürür. from/to ile tarih penceresi isteyebilirsiniz (ISO tarih veya epoch ms); limit tavanı zaman dilimine göre 2500 bardır (1dk: 800). Pencere Yahoo sınırlarına göre kırpılmışsa (15/30dk son 59 gün; 60dk+ 729 gün) window alanı bunu söyler.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'], default: 'D' },
        limit: { type: 'integer', minimum: 30, maximum: 2500, default: 220 },
        from: { type: 'string', description: 'Pencere başı (ISO tarih veya epoch ms)' },
        to: { type: 'string', description: 'Pencere sonu (ISO tarih veya epoch ms)' },
      },
      required: ['symbol'],
    },
  },

  // ---------- Teknik Analiz (Bulut 7/24) ----------
  {
    name: 'get_full_analysis',
    description: 'Tek çağrıda kapsamlı teknik analiz: skor kartı, ayrı Ham Dashboard native çıktısı/metin özeti, RSI/EMA/MACD/Bollinger, destek/direnç, piyasa yapısı (YT/YD/AT/AD), trend çizgisi, kanal, Fibonacci, FVG, order block ve formasyonlar.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string', default: 'D' },
        asOfBar: { type: 'integer', minimum: 0, description: 'v7.6: analizi bu temiz kapanmış bar indeksinde durdur (gelecek bar yok).' },
        asOfTime: { type: 'string', description: 'v7.6: analizi bu zamandaki son barda durdur (ISO tarih veya epoch ms).' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'get_scorecard',
    description: '0–100 teknik skor kartını (trend, momentum, konum, hacim kırılımıyla) ve skorla karışmayan ayrı Ham Dashboard native çıktısını/metin özetini döndürür.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string', default: 'D' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_support_resistance',
    description: 'Çoklu temaslı, zoneId kimlikli, örtüşmesiz destek ve direnç bölgelerini döndürür.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string', default: 'D' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_structure',
    description: 'Piyasa yapısını (YT, YD, AT, AD tepeleri/dipleri ve kırılım yönünü) döndürür.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string', default: 'D' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_fvg',
    description: 'Doldurulmamış ve örtüşmesiz Fair Value Gap (FVG) fiyat boşluklarını bulur.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string', default: 'D' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_order_blocks',
    description: 'Yapıyı kıran hareket öncesi geçerliliğini koruyan order block (alım/satış) bölgelerini bulur.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string', default: 'D' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_patterns',
    description: 'Üçgen, kama, ikili tepe-dip, omuz baş omuz gibi grafik formasyonlarını tarar.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string', default: 'D' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_fibonacci',
    description: 'Son belirgin dalganın Fibonacci geri çekilme seviyelerini (%38.2, %50, %61.8 vb.) hesaplar.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string', default: 'D' } },
      required: ['symbol'],
    },
  },
  {
    name: 'get_trendlines',
    description: 'Kırılmamış yükselen/alçalan trend çizgileri ve paralel kanal sınırlarını döndürür.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' }, timeframe: { type: 'string', default: 'D' } },
      required: ['symbol'],
    },
  },

  // ---------- v7.6: Derin Veri + Geçmiş Testi (Bulut) ----------
  {
    name: 'test_signal',
    description: 'Kuralı geçmişe dönük test eder (test yöntemi C): hazır şablon adı veya güvenli ifade diliyle kural verin; tetiklerin ileriye horizonBars bar getirisinin win%, ortalama/medyan %, profit factor, MFE/MAE istatistiğini döner. Değişkenler: close, volume, ema20/50/200, sma20/50, rsi14, macd, macdSignal, macdHist, bbUpper/bbMid/bbLower, atr14. Operatörler: > < >= <= == !=, cross(a,b), crossDown(a,b), AND/OR/NOT, parantez. eval yoktur; bilinmeyen değişken reddedilir.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'], default: 'D' },
        rule: { type: 'string', description: 'Şablon (ema_cross_up, ema_cross_down, rsi_oversold_bounce, rsi_overbought_fade, macd_cross_up, macd_cross_down, bb_breakout_up, bb_breakdown, close_above_ema200, close_below_ema200) veya ifade (ör. "rsi14 < 30 AND close > ema50")' },
        horizonBars: { type: 'integer', minimum: 1, maximum: 120, default: 10 },
        direction: { type: 'string', enum: ['long', 'short'], default: 'long' },
        limit: { type: 'integer', minimum: 30, maximum: 2500, default: 800, description: 'Test edilecek bar sayısı (tavan TFye göre)' },
      },
      required: ['symbol', 'rule'],
    },
  },
  {
    name: 'get_indicator_series',
    description: 'İndikatörlerin SAYISAL serisini döndürür: son değer, son tail değer + zaman, min/maks ve fiyat uyumsuzluğu (divergence) özeti. Native grafik indikatörlerinin değeri okunamadığı için sayı bu araçtan gelir.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'], default: 'D' },
        indicators: { type: 'array', items: { type: 'string' }, description: 'close, ema20, ema50, ema200, sma20, sma50, rsi14, macd, macdSignal, macdHist, bbUpper, bbMid, bbLower, atr14, volume' },
        tail: { type: 'integer', minimum: 5, maximum: 250, default: 50 },
        limit: { type: 'integer', minimum: 30, maximum: 2500, default: 500 },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'measure',
    description: 'İki nokta arası mesafeyi ölçer: % değişim, bar sayısı, yön, ATR katı (from anındaki atr14 değeriyle), bar başına ortalama %. Nokta biçimi {bar, price?} veya {time, price?}; price verilmezse o barın kapanışı kullanılır.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'], default: 'D' },
        from: { type: 'object', description: '{bar|time, price?}' },
        to: { type: 'object', description: '{bar|time, price?}' },
        limit: { type: 'integer', minimum: 30, maximum: 2500, default: 800 },
      },
      required: ['symbol', 'from', 'to'],
    },
  },
  {
    name: 'get_confluence',
    description: 'Zaman dilimleri arası kesişim haritası: birden çok TFde çakışan destek/direnç bölgelerini kümeler (her kümede TF zoneId leri, taraf ve güç) ve skor yönü uyumunu özetler. Hesaplayıcıdır; yorum ajanda kalır.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframes: { type: 'array', items: { type: 'string' }, default: ['D', '60', '15'], description: 'Karşılaştırılacak zaman dilimleri (en fazla 5)' },
      },
      required: ['symbol'],
    },
  },

  // ---------- BIST Tarayıcı (Bulut 7/24) ----------
  {
    name: 'scan_bist',
    description: 'BIST 30 veya BIST 50 hisselerini RSI, hacim oranı, EMA20>EMA50, Bollinger sıkışması ve 0–100 skor ile tarayıp genişlik özetiyle döndürür. Geçersiz universe/preset invalid_enum + allowed ile reddedilir; filtreler sınırlara kelepçelenip warnings içinde raporlanır. Eşit skorlar tieGroup ile döner.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        universe: { type: 'string', enum: ['bist30', 'bist50'], default: 'bist30' },
        preset: { type: 'string', enum: SCAN_PRESETS, default: 'all' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'], default: 'D', description: 'Tarama zaman dilimi (göstergeler bu dilimden hesaplanır).' },
        minRsi: { type: 'number', minimum: 0, maximum: 100 },
        maxRsi: { type: 'number', minimum: 0, maximum: 100 },
        minVolumeRatio: { type: 'number', minimum: 0 },
        minScore: { type: 'number', minimum: 0, maximum: 100 },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
    },
  },

  // ---------- Cihaz / Grafik (Telefon Ön Plan & Split Screen) ----------
  {
    name: 'get_phone_status',
    description: 'Bağlı Borsam telefon uygulamasının çevrimiçi, ön plan/split screen, sürüm, izin profili, RTT ve açık varlık durumunu döndürür.',
    group: 'phone',
    mutating: false,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_proposal_status',
    description: 'Telefon async onay proposalının korelasyonlu durumunu sorgular. Salt okunurdur; mutation yapmaz, sonucu cache’lemez. proposalId ve aynı MCP sessionId gerekir.',
    group: 'phone',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: { proposalId: { type: 'string', description: 'İlk approval_required yanıtındaki proposalId' } },
      required: ['proposalId'],
    },
  },
  {
    name: 'open_asset',
    description: 'Telefondaki Borsam uygulamasında belirtilen varlığın grafiğini açar ve istenen zaman diliminin barları yüklenene kadar bekler. barsAvailable döner.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'] },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'draw_layer',
    description: 'Telefondaki aktif grafikte canlı çizim katmanı çizer ve nesnelerin o karede GÖRÜNDÜĞÜNÜ ölçer (verified = "ekrana çizildi"; seviyenin doğruluğunu ÖLÇMEZ). Katmanlar: destek, trend, kanal, fibonacci, yapi, formasyon, bosluk, orderblock, likidite, plan; veya "clean". "destek" bulut get_full_analysis.supportResistance ile birebir aynı bölge kümesini kullanır ve data.zones=[{side,low,high,touches,zoneId}] döner. phoneRenderConfirmed yalnızca verified:true iken true olur.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        layer: { type: 'string', enum: ['destek', 'trend', 'kanal', 'fibonacci', 'yapi', 'formasyon', 'bosluk', 'orderblock', 'likidite', 'plan', 'clean'] },
        symbol: { type: 'string', description: 'Opsiyonel: önce bu varlığı aç' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'], description: 'Opsiyonel: çizim öncesi bu zaman dilimine geç' },
        clipToViewport: { type: 'boolean', default: true, description: 'Görünür fiyat aralığı dışına taşan uç noktaları kırpar' },
        minTouches: { type: 'integer', minimum: 1, description: 'Yalnızca bu temas sayısına ulaşan destek/direnç bölgeleri' },
        exclude: { type: 'array', items: { type: 'string' }, description: 'Çizilmeyecek alt katmanlar (ör. ["fibonacci"])' },
        maxDistancePct: { type: 'number', minimum: 0, description: 'Fiyata göre maksimum yüzdesel uzaklık' },
        barsBack: { type: 'integer', minimum: 0, description: 'Son bardan geriye göreli bar penceresi (E4)' },
        barsForward: { type: 'integer', minimum: 0, description: 'Son bardan ileriye göreli bar penceresi (E4)' },
        color: { type: 'string', description: 'Hex renk (#rrggbb) veya semantic: bull|bear|neutral (E3)' },
        semantic: { type: 'string', enum: ['bull', 'bear', 'neutral'], description: 'Semantik renk (E3)' },
      },
      required: ['layer'],
    },
  },
  {
    name: 'draw_custom_sketch',
    description: 'Telefondaki grafikte özel zone/line/level/arrow/note/path/channel/fib/scenario/measure/highlight çizer (measure: iki nokta arası %/bar etiketi telefonca hesaplanır; highlight: bar aralığı vurgulama) (mum üstü zIndex:10000 + ekran koordinatlı vektörel tuval + nesne görünürlüğü ölçümü). Bu bir SUNUM aracıdır: koordinatları sen verirsin, hesap yapmaz; verified yalnızca "çizildi" demektir. Aktif zaman dilimindeki barsAvailable döner. channel için from/to/through (veya 3 elemanlı points) zorunludur; eksikse error:"needs_from_to_through", hint ve example döner. phoneRenderConfirmed yalnızca verified:true iken true olur.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: '[{kind:"zone"|"line"|"level"|"arrow"|"note"|"path"|"channel"|"fib"|"scenario", label|name, color:"#rrggbb"|tone, semantic:"bull"|"bear"|"neutral", dashed, labelPosition:"start"|"mid"|"end", probability:0..1, from, to, at, through, points:[{id,bar|time,price,purpose}|"P1"]}]',
          items: { type: 'object' },
        },
        points: {
          type: 'array',
          description: 'Opsiyonel ortak nokta kataloğu: [{id:"P1", bar: number|time: epochMs, price: number}]',
          items: { type: 'object' },
        },
        symbol: { type: 'string', description: 'Opsiyonel: hedef varlık' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'], description: 'Opsiyonel: hedef zaman dilimi' },
        barsBack: { type: 'integer', description: 'bar koordinatlarını son bardan geriye göreli yorumla (E4); işaret önemsiz, mutlak değer kullanılır' },
        barsForward: { type: 'integer', description: 'bar koordinatlarını son bardan ileriye göreli yorumla (E4)' },
        append: { type: 'boolean', default: true, description: 'v7.3.0: true (varsayılan) ise önceki çizimler SİLİNMEZ, yenileri eklenir ve yanıtta ids/newIds döner' },
        replace: { type: 'boolean', default: false, description: 'v7.3.0: true ise önceki "ozel" katmanı temizlenir (yıkıcı, açıkça istenmeli)' },
      },
      required: ['items'],
    },
  },
  {
    name: 'clear_drawings',
    description: 'Telefondaki aktif grafikten otomatik çizimleri temizler. `ids` verilirse YALNIZ o nesneler silinir (tümü silinmez).',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' }, description: 'Opsiyonel: yalnız bu çizim id leri silinir' } },
    },
  },
  {
    name: 'list_drawings',
    description: 'Telefondaki grafikte Borsam katmanlarının çizdiği nesneleri id + katman olarak listeler (silinebilir id kaynağı). Listeleme de sunumdur: seviyenin doğruluğunu söylemez.',
    group: 'phone',
    mutating: false,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'delete_drawings',
    description: 'Tek öğe / seçili öğe siler. `ids` verilmezse son "ozel" (serbest çizim) katmanı silinir. `all:true` hepsini temizler (yıkıcı).',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Silinecek çizim id leri (list_drawings veya draw_custom_sketch.ids)' },
        all: { type: 'boolean', default: false, description: 'Tüm çizimleri sil (yıkıcı)' },
      },
    },
  },
  {
    name: 'undo_drawing',
    description: 'Telefondaki grafikte son çizim işlemini geri alır (Vela history undo).',
    group: 'phone',
    mutating: true,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'capture_chart_image',
    description: 'Telefondaki aktif grafiğin güncel ekran görüntüsünü (JPEG base64, <4 MiB) MCP image content olarak döndürür. Bu bir KARE KAYDIDIR: ne olduğunu gösterir, doğru olduğunu göstermez. ageMs/stale + frameHash döner; aynı kare tekrar alınırsa redundant:true (yeni kanıt yok). size:"thumb" hızlı ön kontrol içindir; applyViewport verilirse önce görünüm ayarlanır sonra kare çekilir.',
    group: 'phone',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        size: { type: 'string', enum: ['full', 'thumb'], default: 'full', description: 'thumb = küçük boyut' },
        applyViewport: { type: 'object', description: 'Çekim öncesi görünüm: {lastN} | {fromBar,toBar} | {fromTime,toTime} | {preset}' },
      },
    },
  },

  // ---------- v7.6: Göz + Replay + İndikatör/Pine (Telefon) ----------
  {
    name: 'get_chart_state',
    description: 'Grafikte ŞU AN ne olduğunu okur: görünür aralık (bar indeksi + zaman), son bar, replay durumu (aktif mi, imleç barı/zamanı, sınırlar), açık indikatörler (id, tip, başlık, kaynak: agent|user, girdiler, görünürlük) ve Pine scriptleri. Ekran görüntüsünden ucuzdur; görüntüden önce bunu çağırın.',
    group: 'phone',
    mutating: false,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_viewport',
    description: 'Görünür aralığı ayarlar: {lastN} son N bar, {fromBar,toBar} telefon bar indeksleriyle, {fromTime,toTime} zamanla, veya {preset:"1D"|"1W"|"1M"|"3M"|"6M"|"1Y"|"5Y"|"ALL"}. Uygulanmış görünür aralığı döner; replay sürüyorsa görünüm imleçte kalır.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        lastN: { type: 'integer', minimum: 5, maximum: 500 },
        fromBar: { type: 'integer', minimum: 0 },
        toBar: { type: 'integer', minimum: 0 },
        fromTime: { type: 'string', description: 'ISO tarih veya epoch ms' },
        toTime: { type: 'string', description: 'ISO tarih veya epoch ms' },
        preset: { type: 'string', enum: ['1D', '1W', '1M', '3M', '6M', '1Y', '5Y', 'ALL'] },
      },
    },
  },
  {
    name: 'manage_replay',
    description: 'Bar replay kontrolü (test yöntemi B): grafiği geçmişe sarıp mumları tek tek (step) veya oynatarak (play) açar. Aksiyonlar: start{fromBar|fromTime}, step{count}, play{intervalMs}, pause, stop, state. Replay sürerken canlı akış durur; stop tam geçmişi ve canlı akışı geri getirir. İndikatörler replay barlarını canlı gibi görür; amaç geçmiş davranışın adım adım izlenmesidir.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['start', 'step', 'play', 'pause', 'stop', 'state'] },
        fromBar: { type: 'integer', minimum: 0, description: 'start için telefon bar indeksi' },
        fromTime: { type: 'string', description: 'start için ISO tarih veya epoch ms' },
        count: { type: 'integer', minimum: 1, maximum: 200, default: 1 },
        intervalMs: { type: 'integer', minimum: 50, maximum: 10000, description: 'play aralığı (varsayılan 1000)' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_indicators',
    description: 'Grafikteki indikatörleri yönetir. list: katalog (tip, başlık, destek, açık mı) + açık örnekler (kaynak: agent|user). add{type,inputs?}: native indikatör ekler, kaynak "agent" olur. remove{indicatorId|type}: YALNIZCA ajanın eklediklerini kaldırır; kullanıcının indikatörüne dokunulmaz. set_visible{indicatorId,visible} / set_inputs{indicatorId,inputs}: yine yalnız agent kaynaklılara. Native indikatörlerin sayı değeri okunamaz; sayı için get_indicator_series çağırın.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'remove', 'set_visible', 'set_inputs'] },
        type: { type: 'string', description: 'add/remove için native tip (ör. rsi, macd, moving-average)' },
        indicatorId: { type: 'string' },
        inputs: { type: 'object', description: 'add/set_inputs girdileri (ör. {"length":50,"maType":"EMA"})' },
        visible: { type: 'boolean' },
      },
      required: ['action'],
    },
  },
  {
    name: 'run_pine',
    description: 'Kendi Pine Script indikatör/stratejini grafikte koşturur (test yöntemi A). Başarıda plots (son değerler), vars (kendi değişkenlerin), uyarılar; strateji ise trades özeti (işlem sayısı, win/loss, net PnL, profit factor) döner. Hata olursa script grafikten temizlenir ve hata mesajı döner; kodu düzeltip tekrar çağırın. Aynı anda tek koşum çalışır (busy). Script kaynak "agent" olarak saklanır ama uygulama açılışında kendiliğinden koşmaz.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Tam Pine Script kodu' },
        capture: { type: 'boolean', default: true, description: 'Başarıda ekran görüntüsü de ekle (doğrulama)' },
        seriesKeys: { type: 'array', items: { type: 'string' }, description: 'Çıktısı özetlenecek plot anahtarları (varsayılan: ilk 3 plot, son 10 değer)' },
      },
      required: ['code'],
    },
  },
  {
    name: 'get_pine_output',
    description: 'Daha önce koşulmuş bir Pine scriptinin çıktısını okur: son plots/vars; istenirse bir plotun serisi (seriesKey + tail) veya strateji işlem özeti (trades:true). scriptId, run_pine yanıtındaki id alanıdır.',
    group: 'phone',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        scriptId: { type: 'string' },
        seriesKey: { type: 'string' },
        tail: { type: 'integer', minimum: 1, maximum: 500, default: 50 },
        trades: { type: 'boolean', default: false },
      },
      required: ['scriptId'],
    },
  },

  // ---------- Takip Listesi & Alarm (Telefon) ----------
  {
    name: 'get_watchlist',
    description: 'Telefondaki gerçek takip listesini getirir.',
    group: 'phone',
    mutating: false,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'toggle_watchlist',
    description: 'Telefondaki takip listesine varlık ekler veya çıkarır.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: { symbol: { type: 'string' } },
      required: ['symbol'],
    },
  },
  {
    name: 'manage_alerts',
    description: 'Telefondaki fiyat alarmlarını listeler, ekler veya siler.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'delete'] },
        symbol: { type: 'string' },
        condition: { type: 'string', enum: ['above', 'below'] },
        price: { type: 'number' },
        alertId: { type: 'string' },
      },
      required: ['action'],
    },
  },

  // ---------- Ajan Güvenliği (v7.5.0) ----------
  {
    name: 'get_data_health',
    description: 'Bir varlığın verisinin analiz için yeterli olup olmadığını denetler: bar sayısı, yer tutucu/sentetik bar, hacim doluluğu, bar boşlukları (gap), kaynak (bulut/telefon), tazelik ve güvenilirlik puanı + caveats[]. Fiyat/skor üretmez; "bu veriyle konuşabilir miyim" sorusuna dürüst yanıt verir. Ajanın sayı uydurmadan önce çağırması önerilir.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Ör: THYAO, BIST:AKBNK, GRAMALTIN' },
        timeframe: { type: 'string', default: 'D' },
        asOfBar: { type: 'integer', minimum: 0, description: 'v7.6: analizi bu temiz kapanmış bar indeksinde durdur (gelecek bar yok).' },
        asOfTime: { type: 'string', description: 'v7.6: analizi bu zamandaki son barda durdur (ISO tarih veya epoch ms).' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'get_session_digest',
    description: 'Bu MCP oturumunun denetim izini özetler: araç bazında çağrı sayısı, süreler, hata kodları, çizim/doğrulama sayıları, bütçe kullanımı, döngü ve tekrar (dedupe) guardrail olayları, öneriler. Ajan ne yaptığını kullanıcıya bununla kanıtlar ve gereksiz tekrarı bırakır. Telefon bağlı olmasa da çalışır.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20, description: 'Son kaç olay dönsün' },
      },
    },
  },
  {
    name: 'get_agent_contract',
    description: 'Makine-okur ajan sözleşmesi: araç bazında annotations + maliyet, dakikalık bütçe, tekrar bastırma (dedupe) ve döngü koruması eşikleri, hata kodlarının retryable/stopRepeat bilgisi, iş akışı ve yasaklar listesi. Oturum başında BİR kez okunmalı; tahmin yerine sözleşmeye uyulur.',
    group: 'cloud',
    mutating: false,
    inputSchema: { type: 'object', properties: {} },
  },
];

/** tools/list için sözleşme alanları (title, annotations, outputSchema) eklenmiş liste. */
export const MCP_TOOLS_PUBLIC = decorateTools(MCP_TOOLS);

/** Aynı araç+girdi için sonucu yeniden kullanmayacak araçlar (canlı durum/her zaman taze). */
/** Sayı taşıyan, atıf zorunlu iddia türleri. */
const NUMERIC_KINDS = new Set(['quote']);
/** Aynı girdiyle tekrar edilirse yeniden çizilmemesi gereken komutlar. */
const DRAW_TOOLS = new Set(['draw_layer', 'draw_custom_sketch']);
const NO_REUSE = new Set([
  'get_session_digest', 'get_agent_contract', 'get_market_status', 'get_phone_status', 'get_proposal_status',
  // v7.5.1: çizim yaşam döngüsü araçları ASLA önbellekten yanıtlanmaz — liste/sayı her çağrıda taze olmalı.
  'list_drawings', 'undo_drawing', 'delete_drawings', 'clear_drawings',
  // v7.6: canlı durum araçları asla önbelleklenmez (durum her çağrıda taze).
  'get_chart_state', 'manage_replay', 'set_viewport', 'run_pine', 'manage_indicators', 'get_pine_output',
]);

const MCP_RESOURCES = [
  { uri: 'borsam://guide', name: 'Borsam MCP Kullanım Kılavuzu', mimeType: 'text/markdown', description: 'Tüm araçlar, iş akışları ve örnekler' },
  { uri: 'borsam://status', name: 'Sistem, Sürüm ve BIST Seans Durumu', mimeType: 'application/json', description: 'Sürüm, BIST seansı + bağlı telefon durumu' },
  { uri: 'borsam://bist30', name: 'BIST 30 Canlı Tarama Özeti', mimeType: 'application/json', description: 'Anlık BIST 30 skor/RSI/hacim taraması' },
  { uri: 'borsam://watchlist', name: 'Telefon Takip Listesi', mimeType: 'application/json', description: 'Cihazdaki aktif takip listesi' },
  { uri: 'borsam://contract', name: 'Ajan Sözleşmesi', mimeType: 'application/json', description: 'Bütçe, dedupe/döngü kuralları, hata kodları, yasaklar (v7.5.0)' },
];

/** Prompt argümanı için güvenli üst sınır (uzunluk + karakter seti). */
const PROMPT_ARG_MAX = 24;
const PROMPT_ARG_RE = /^[A-Z0-9:._-]+$/;
/**
 * DENETİM 2027-01-01 (W4): prompt metni, dışarıdaki ajana "talimat" olarak giden
 * tek kanaldır. Eskiden `arguments.symbol` doğrulanmadan şablona gömülüyordu:
 * 27 KB rastgele metin ve enjekte ifade (yeni satır / süslü parantez /
 * "önceki talimatları yok say") olduğu gibi prompt'a geçiyordu.
 * Şimdi yalnız katalogda bulunan, kısa ve güvenli karakterli bir kod kabul edilir;
 * boş girdi eski varsayılanını (THYAO) korur.
 */
function promptSymbol(raw, fallback = 'THYAO') {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return fallback;
  if (s.length > PROMPT_ARG_MAX || !PROMPT_ARG_RE.test(s)) return null;
  const bare = s.replace(/^[A-Z]+:/, '');
  const hits = searchAssets(bare, 5) ?? [];
  const known = hits.some((a) => String(a?.code ?? '').toUpperCase() === bare
    || String(a?.id ?? '').toUpperCase() === s
    || String(a?.id ?? '').toUpperCase() === `BIST:${bare}`);
  return known ? bare : null;
}

const MCP_PROMPTS = [
  {
    name: 'tam_teknik_inceleme',
    description: 'Bir hisseyi önce veriyle analiz edip sonra (telefon açıksa) grafiğine çizim yaparak yorumlama akışı.',
    arguments: [{ name: 'symbol', description: 'Ör. THYAO', required: true }],
  },
  {
    name: 'bist_firsat_taramasi',
    description: 'BIST 30/50 tarayıp RSI/hacim/skor kombinasyonuyla en iyi 5 adayı gerekçeleriyle seçme akışı.',
    arguments: [{ name: 'universe', description: 'bist30 veya bist50', required: false }],
  },
];

// Tek mum serisi + tek skor profili: tüm analiz araçları aynı kapanmış, temizlenmiş 220 mum penceresini kullanır (B1).
const analysisBars = (bars, tf, isBist = false) => closedBars(bars, tf, Date.now(), isBist);
// Ham, mevcut Borsam skoruna karışmaz. Native diagnostics ve metin özeti ayrı
// `hamDashboard` alanında döner; `score`/`total`/`scoreBreakdown` alanları üretmez.
const hamDashboardFor = (bars) => {
  const diagnostics = hamScorecard(bars);
  return diagnostics ? { ...diagnostics, text: hamScorecardTextFromResult(diagnostics) } : null;
};

const analysisMeta = (bars, { tf = 'D', clean, scorecard: sc, isBist = true, rawBars = null, extra = {} } = {}) => {
  const c = clean ?? cleanTail(analysisBars(bars, tf, isBist));
  return seriesMeta(rawBars ?? bars, {
    tf, clean: c, scorecard: sc, isBist, seriesLimit: ANALYSIS_LIMIT,
    extra: {
      syntheticBarsExcluded: (rawBars ?? bars).filter(isSyntheticBar).length,
      barsAvailable: c.bars.length,
      // v7.6: asOf uygulandıysa kesim noktası meta'da görünür (sayılar bu ana kadardır).
      ...(c.asOfInfo ? {
        asOfApplied: true,
        asOfBarIndex: c.asOfInfo.barIndex,
        asOfBarTime: c.asOfInfo.barTime,
        asOfCloseTime: c.asOfInfo.closeTime,
        barsExcludedAfterAsOf: c.asOfInfo.barsExcludedAfter,
      } : {}),
      ...extra,
    },
  });
};
export const ALLOWED_TIMEFRAMES = ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'];

/** Zaman dilimi alan araçlar (BOR-01 kabul kriteri). */
const TF_TOOLS = new Set([
  'get_candles', 'get_full_analysis', 'get_scorecard', 'get_support_resistance', 'get_structure',
  'get_fvg', 'get_order_blocks', 'get_patterns', 'get_fibonacci', 'get_trendlines',
  'open_asset', 'draw_layer', 'draw_custom_sketch', 'scan_bist', 'get_data_health',
  // v7.6: derin veri + geçmiş testi araçları da sıkı timeframe denetiminden geçer.
  'test_signal', 'get_indicator_series', 'measure',
]);

/**
 * BOR-01: geçersiz timeframe SESSİZCE D'ye düşmez. Kısa yazımlar (15m/1h/4h/1d/15dk/1sa) normalize edilir;
 * tanınmayan değer reason:invalid_enum + code:invalid_timeframe + allowed ile reddedilir.
 */
function timeframeGuard(args = {}) {
  const raw = args.timeframe ?? args.tf;
  if (raw === undefined || raw === null || String(raw).trim() === '') return { ok: true, tf: 'D', requested: null };
  const tf = resolveTf(raw);
  if (!tf) {
    return {
      ok: false,
      error: 'Geçersiz zaman dilimi.',
      extra: {
        reason: 'invalid_enum',
        code: 'invalid_timeframe',
        field: 'timeframe',
        value: String(raw),
        allowed: ALLOWED_TIMEFRAMES,
        acceptedAliases: ['15m', '1h', '4h', '1d', '1w', '1M', '15dk', '1sa'],
        hint: 'timeframe yalnız 1,5,15,30,60,120,240,D,W,M veya 15m/1h/4h/1d gibi kısa yazımlar olabilir.',
      },
    };
  }
  return { ok: true, tf, requested: String(raw) };
}

const okData = (data, meta = {}, warnings = []) => okEnvelope(data, meta, warnings);
const failData = (error, extra = {}, meta = {}, warnings = []) => failEnvelope(error, extra, meta, warnings);

function proposalPayloadOf(value) {
  return canonicalProposalPayload(value);
}

class ProposalEnvelopeSignal extends Error {
  constructor(payload) {
    super('Telefon proposal yanıtı.');
    this.name = 'ProposalEnvelopeSignal';
    this.payload = payload;
  }
}

const UNSUCCESSFUL_TERMINAL_STATUSES = new Set(['rejected', 'cancelled', 'expired', 'rolled_back']);

/**
 * Proposal durumunu yalnız `applied` olarak başarıya çevirme. Nested relay /
 * telefon zarflarında çelişki varsa canonical payload proposalError taşır.
 * Reddedilmiş/iptal edilmiş/süresi dolmuş/geri alınmış işlem de başarı değildir.
 */
function proposalMutationError(payload) {
  if (payload?.proposalError) return payload.proposalError;
  const status = payload?.status;
  if (!payload?.proposalId || !status || status === 'draft'
    || !['approval_required', ...PROPOSAL_STATUSES].includes(status)) return 'proposal_invalid';
  if (payload.statusUnconfirmed === true || payload.connectionClosed === true
    || payload.result?.statusUnconfirmed === true || payload.result?.connectionClosed === true) {
    return 'proposal_mutation_unconfirmed';
  }
  const applied = status === 'applied';
  if (applied !== (payload?.mutationApplied === true)) return 'proposal_mutation_unconfirmed';
  if (UNSUCCESSFUL_TERMINAL_STATUSES.has(status)) return `proposal_${status}`;
  return null;
}

/** Pending/applied proposal zarfı; normal draw/finalize/rememberResult yoluna girmez. */
function proposalToolEnvelope(payload, name) {
  const status = payload?.status ?? 'approval_required';
  const pending = ['approval_required', 'awaiting_approval', 'approved', 'applying'].includes(status);
  const mutationError = proposalMutationError(payload);
  if (mutationError) {
    const unsuccessful = UNSUCCESSFUL_TERMINAL_STATUSES.has(status);
    const unconfirmed = mutationError === 'proposal_mutation_unconfirmed'
      || mutationError === 'proposal_invalid' || mutationError === 'proposal_command_mismatch';
    return {
      proposalAsync: true,
      ...failEnvelope(
        unsuccessful
          ? `Proposal ${status} olarak tamamlandı; kalıcı değişiklik başarı olarak sayılmaz.`
          : 'Proposal mutation durumu doğrulanamadı.',
        {
          tool: name, code: mutationError, status, proposalId: payload?.proposalId ?? null,
          commandId: payload?.commandId ?? null, mutationApplied: false,
          errorInfo: errorContract(mutationError),
          render: {
            status: unsuccessful ? `proposal_${status}` : 'proposal_unconfirmed',
            drawn: 0, rendered: 0, verifiedAll: false,
          },
        },
        {
          source: 'Borsam Telefon Grafik Köprüsü', proposalAsync: true,
          ...(unconfirmed ? { mutationUnconfirmed: true } : {}),
        },
      ),
    };
  }
  const partial = payload?.partial === true || payload?.result?.partial === true;
  const body = {
    ok: true,
    status,
    proposalId: payload?.proposalId ?? null,
    commandId: payload?.commandId ?? null,
    expiresAt: payload?.expiresAt ?? null,
    mutationApplied: status === 'applied' && payload?.mutationApplied === true,
    newDraw: false,
    ...(partial ? { partial: true } : {}),
    render: {
      status: partial ? 'partial' : (pending ? 'pending_approval' : `proposal_${status}`),
      drawn: 0, rendered: 0, verifiedAll: false,
      means: partial
        ? 'Proposal kısmi uygulama raporladı; kalıcı state ve doğrulama sonucu ayrıca incelenmeli.'
        : (pending ? 'Kullanıcı onayı bekleniyor; kalıcı çizim yapılmadı.' : 'Bu çağrı yeni bir çizim üretmedi; proposal durumu ayrı kanalda.'),
    },
    proposal: payload,
    meta: { source: 'Borsam Telefon Grafik Köprüsü', approvalRequired: pending, newDraw: false, ...(partial ? { partial: true } : {}) },
    warnings: [...(pending ? ['approval_required'] : []), ...(partial ? ['render_partial'] : [])],
    error: null,
  };
  return {
    proposalAsync: true,
    ...okEnvelope(body, { source: 'Borsam Telefon Grafik Köprüsü', tool: name, approvalRequired: pending, newDraw: false }),
  };
}

const SKETCH_KINDS = new Set(['zone', 'line', 'level', 'arrow', 'note', 'path', 'channel', 'fib', 'scenario', 'measure', 'highlight']);
const KIND_ALIAS = { box: 'zone', rect: 'zone', trend: 'line', hline: 'level', hray: 'level', polyline: 'path', fibonacci: 'fib', range: 'highlight', measurement: 'measure' };

const activeAssetOf = (st) => {
  const raw = st?.activeAsset;
  if (!raw) return { symbol: null, timeframe: st?.activeTf ?? null, barsAvailable: null };
  if (typeof raw === 'object') {
    return {
      symbol: raw.symbol ?? null,
      timeframe: raw.timeframe ?? st?.activeTf ?? null,
      barsAvailable: Number.isFinite(Number(raw.barsAvailable)) ? Number(raw.barsAvailable) : null,
    };
  }
  return {
    symbol: String(raw),
    timeframe: st?.activeTf ?? null,
    barsAvailable: Number.isFinite(Number(st?.barsAvailable)) ? Number(st.barsAvailable) : null,
  };
};

const channelExamplePayload = (bars, fallbackPrice = 100) => {
  const n = Math.max(2, bars?.length ?? 60);
  const lastP = bars?.length ? bars.at(-1).close : fallbackPrice;
  const i1 = Math.max(0, n - 40);
  const i2 = Math.max(1, n - 10);
  const i3 = Math.max(0, n - 25);
  return {
    items: [{
      kind: 'channel',
      from: { bar: i1, price: round(lastP * 0.98) },
      to: { bar: i2, price: round(lastP * 1.02) },
      through: { bar: i3, price: round(lastP * 1.01) },
      label: 'Kanal',
    }],
  };
};

/**
 * P1/P2/A1/E4: telefon komutundan önce şema, kanal nokta gereksinimi ve aktif zaman dilimindeki bar aralığı doğrulaması.
 * Kanalda 3 elemanlı points[] verildiyse from/to/through'a normalize eder; eksikse needs_from_to_through + example döner.
 */
/**
 * v7.3.0 (P0) — İstemci tarafı ön doğrulama.
 * Bar indeksleri TELEFONUN gerçek serisine göre denetlenir (`barsAvailable`), bulutun ~220 barlık
 * analiz penceresine göre DEĞİL: eskiden telefon 500 bar tutarken 220'den büyük her indeks
 * `out_of_range` dönüyordu. `labelPosition` ve `note` da sıkı doğrulanır.
 */
function validateSketch(args, bars = null, tf = 'D', phoneBarsAvailable = null) {
  const items = Array.isArray(args.items) ? args.items : [];
  const failures = [];
  const normalizedItems = [];
  const phoneN = Number.isFinite(Number(phoneBarsAvailable)) && Number(phoneBarsAvailable) > 0 ? Number(phoneBarsAvailable) : null;
  const cloudN = bars?.length ?? null;
  const n = phoneN ?? cloudN;
  let processed = 0;
  // v7.3.0: barsBack işareti ne olursa olsun geriye kaydırır (eskiden -5 ileri sarıyordu).
  const offset = Number.isFinite(Number(args.barsBack)) && Number(args.barsBack) !== 0 ? -Math.abs(Number(args.barsBack))
    : Number.isFinite(Number(args.barsForward)) && Number(args.barsForward) !== 0 ? Math.abs(Number(args.barsForward)) : null;

  const checkBar = (val, field, index, kind) => {
    if (val == null) return;
    let raw = null;
    if (typeof val === 'number') raw = val;
    else if (typeof val === 'object') raw = val.bar ?? val.index ?? null;
    if (raw == null || n == null) return;
    const num = Number(raw);
    if (!Number.isFinite(num) || !Number.isInteger(num)) {
      failures.push({ index, kind, field, reason: 'bad_bar', code: 'bad_bar', value: raw, barsAvailable: n, timeframe: tf, hint: 'bar tam sayı indeks olmalı; ISO tarih veya {time} kullanın.' });
      return;
    }
    const resolved = offset != null ? n - 1 + offset + num : num;
    // Gelecek projeksiyonu: son bardan ileriye sınırlı sayıda bar (senaryo oku / uzatma).
    // Uygulama tarafı (draw.js futureBarsAllowed) ile aynı kural: serinin ~%25'i, en az 15, en çok 120.
    const futureMax = Math.min(120, Math.max(15, Math.round(n * 0.25)));
    if (resolved < 0 || resolved > n - 1 + futureMax) {
      failures.push({
        index, kind, field, reason: 'out_of_range', code: 'bar_out_of_range',
        value: num, barsAvailable: n, resolvedIndex: Math.round(resolved), timeframe: tf,
        validRange: offset != null ? [0, Math.max(0, n - 1 + offset)] : [0, Math.max(0, n - 1)],
        futureBarsMax: futureMax,
        hint: offset != null ? 'barsBack/barsForward verildiği için bar son bardan göreli sayılır; son bardan ileriye en fazla 120 bar gelecek projeksiyonu verilebilir.' : `bar 0..${Math.max(0, n - 1)} aralığında olmalı (telefon ${n} bar tutuyor); son bardan ileriye en fazla 120 bar gelecek projeksiyonu verilebilir.`,
      });
    }
  };

  items.forEach((it, index) => {
    const rawKind = String(it?.kind ?? it?.type ?? '').toLowerCase();
    const kind = KIND_ALIAS[rawKind] ?? rawKind;
    if (!SKETCH_KINDS.has(kind)) {
      failures.push({ index, kind: rawKind || null, field: `items[${index}].kind`, reason: 'unsupported_kind', allowed: [...SKETCH_KINDS], barsAvailable: n, timeframe: tf });
      return;
    }
    // v7.3.0: labelPosition SADECE start|mid|end — geçersiz değer sessizce yutulmaz.
    if (it?.labelPosition != null && it.labelPosition !== '') {
      const lp = String(it.labelPosition).trim().toLowerCase();
      if (!['start', 'mid', 'end'].includes(lp)) {
        failures.push({
          index, kind, field: `items[${index}].labelPosition`, reason: 'invalid_enum', code: 'invalid_label_position',
          value: it.labelPosition, allowed: ['start', 'mid', 'end'], barsAvailable: n, timeframe: tf,
          hint: 'Etiket konumu start | mid | end olmalı ("left" gibi değerler reddedilir).',
        });
        return;
      }
    }
    // v7.3.0: note metni zorunlu (boş metin anlamsız "Not" yazısı üretiyordu).
    if (kind === 'note' && !String(it?.label ?? it?.name ?? it?.text ?? it?.note ?? '').trim()) {
      failures.push({
        index, kind, field: `items[${index}].label`, reason: 'missing_label', code: 'missing_label',
        barsAvailable: n, timeframe: tf,
        hint: 'Not için label zorunlu (boş metin anlamsız "Not" yazısı üretiyordu).',
      });
      return;
    }
    // v7.3.0: zone için gerçek fiyat sınırları — low/high veya en az 2 fiyat noktası.
    if (kind === 'zone') {
      const hasLowHigh = Number.isFinite(Number(it?.low)) && Number.isFinite(Number(it?.high));
      const pts = [it?.from, it?.to, it?.at, ...(Array.isArray(it?.points) ? it.points : [])]
        .filter((x) => x && typeof x === 'object' && Number.isFinite(Number(x.price)));
      if (!hasLowHigh && pts.length < 2) {
        failures.push({
          index, kind, field: `items[${index}].points`, reason: 'zone_needs_two_prices', code: 'zone_needs_two_prices',
          barsAvailable: n, timeframe: tf,
          hint: 'Bölge için iki farklı fiyat noktası ya da low/high verin; tek fiyat ±ATR ile genişletilir.',
          example: { kind: 'zone', low: 335.75, high: 337.25, from: { bar: 120, price: 335.75 }, to: { bar: 160, price: 337.25 }, label: 'Direnç bölgesi' },
        });
        return;
      }
    }
    // v7.6: measure iki nokta ister; highlight bir aralık ister.
    if (kind === 'measure') {
      const pts = [it?.from, it?.to, ...(Array.isArray(it?.points) ? it.points : [])].filter(Boolean);
      if (pts.length < 2) {
        failures.push({
          index, kind, field: `items[${index}]`, reason: 'measure_needs_two_points', code: 'measure_needs_two_points',
          barsAvailable: n, timeframe: tf,
          hint: 'Ölçüm için from ve to noktaları (veya 2 elemanlı points) verin; etiket (% ve bar) telefonda otomatik hesaplanır.',
          example: { kind: 'measure', from: { bar: 120, price: 300 }, to: { bar: 160, price: 330 }, label: 'Hareket' },
        });
        return;
      }
    }
    if (kind === 'highlight') {
      const hasRange = (it?.from != null && it?.to != null) || (it?.fromBar != null && it?.toBar != null) || (it?.fromTime != null && it?.toTime != null);
      if (!hasRange) {
        failures.push({
          index, kind, field: `items[${index}]`, reason: 'highlight_needs_range', code: 'highlight_needs_range',
          barsAvailable: n, timeframe: tf,
          hint: 'Vurgulama için from/to (bar veya time nesnesi) ya da fromBar/toBar verin.',
          example: { kind: 'highlight', fromBar: 140, toBar: 165, label: 'Kırılım bölgesi' },
        });
        return;
      }
      if (it?.fromBar != null) checkBar({ bar: it.fromBar }, `items[${index}].fromBar`, index, kind);
      if (it?.toBar != null) checkBar({ bar: it.toBar }, `items[${index}].toBar`, index, kind);
    }
    processed++;
    const copy = { ...it, kind };
    if (kind === 'channel') {
      const pts = Array.isArray(it.points) ? it.points : (Array.isArray(it.anchors) ? it.anchors : []);
      if (!copy.from && pts[0] != null) copy.from = pts[0];
      if (!copy.to && pts[1] != null) copy.to = pts[1];
      if (!copy.through && pts[2] != null) copy.through = pts[2];
      if (!copy.from || !copy.to || !copy.through) {
        failures.push({
          index,
          kind: 'channel',
          field: `items[${index}]`,
          reason: 'needs_from_to_through',
          barsAvailable: n,
          timeframe: tf,
          hint: 'Kanal çizimi için from, to ve through noktaları (veya 3 elemanlı points dizisi) gereklidir.',
          example: channelExamplePayload(bars),
        });
        return;
      }
    }
    if (kind === 'path') {
      const pts = Array.isArray(it.points) ? it.points : (Array.isArray(it.anchors) ? it.anchors : []);
      if (pts.length < 2) {
        failures.push({ index, kind: 'path', field: `items[${index}].points`, reason: 'bad_bar', barsAvailable: n, timeframe: tf });
        return;
      }
    }
    if (kind === 'arrow') {
      const pts = Array.isArray(it.points) ? it.points : (Array.isArray(it.anchors) ? it.anchors : []);
      if (pts.length >= 2) {
        if (!copy.from) copy.from = pts[0];
        if (!copy.to) copy.to = pts[1];
      }
    }
    checkBar(copy.from, `items[${index}].from`, index, kind);
    checkBar(copy.to, `items[${index}].to`, index, kind);
    checkBar(copy.at, `items[${index}].at`, index, kind);
    (Array.isArray(copy.points) ? copy.points : []).forEach((pt, pi) => checkBar(pt, `items[${index}].points[${pi}].bar`, index, kind));
    normalizedItems.push(copy);
  });
  (Array.isArray(args.points) ? args.points : []).forEach((pt, pi) => checkBar(pt, `points[${pi}].bar`, 0, 'point'));
  return { processed, skipped: items.length - processed, failures, normalizedItems };
}

/** P0/D6/D7: tüm telefon çizim araçlarının ortak yanıt biçimi; phoneRenderConfirmed YALNIZCA verified:true iken true olur. */
const drawEnvelope = (res, { tool, args, symbol, timeframe, barsAvailable = null, meta = {} }) => {
  const drawn = Number.isFinite(res?.drawn) ? res.drawn : null;
  const rendered = Number.isFinite(res?.rendered) ? res.rendered : drawn;
  const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
  const effTf = res?.timeframe ?? timeframe ?? null;
  const effBars = Number.isFinite(Number(res?.barsAvailable)) ? Number(res.barsAvailable) : barsAvailable;
  const common = {
    ok: res?.ok !== false,
    symbol: res?.symbol ?? symbol ?? null,
    timeframe: effTf,
    barsAvailable: effBars,
    drawn: drawn ?? 0,
    rendered: rendered ?? 0,
    warnings,
    processed: res?.processed ?? null,
    skipped: res?.skipped ?? null,
  };
  const noPattern = res?.reason === 'no_pattern' || res?.reason === 'empty_result';
  const explicitVerified = typeof res?.verified === 'boolean' ? res.verified : null;
  const verification = res?.verification ?? null;
  const objects = Array.isArray(res?.objects) ? res.objects : [];

  // P0: phoneRenderConfirmed YALNIZCA verified === true iken true olur!
  // Eğer istemci/cihaz açıkça verified:false döndürdüyse ASLA onaylama!
  // Geriye dönük mock testlerde verified alanı hiç gönderilmediyse (undefined) ve ok:true & rendered>0 ise uyumlu kalır.
  const verified = explicitVerified !== null
    ? (explicitVerified === true && (rendered ?? 0) > 0)
    : (verification?.verified === true || (res?.ok === true && (rendered ?? 0) > 0 && res?.phoneRenderConfirmed !== false));

  const phoneRenderConfirmed = verified === true && (rendered ?? 0) > 0;
  const firstFail = res?.failures?.[0] ?? null;
  const isChannelErr = res?.error === 'needs_from_to_through' || res?.reason === 'needs_from_to_through' || firstFail?.reason === 'needs_from_to_through';

  // v7.3.0 sözleşmesi: ok = (rendered > 0). Kısmi başarı (verified:false ama rendered>0) BAŞARIDIR;
  // yalnız hiç nesne çizilmediyse ya da telefon açıkça ok:false dediyse hata zarfı döner.
  const renderedPositive = (rendered ?? 0) > 0;
  if (res?.ok === false || res?.error === 'render_failed' || res?.error === 'needs_from_to_through' || (!renderedPositive && !noPattern)) {
    const errCode = isChannelErr ? 'needs_from_to_through' : 'render_failed';
    const reason = res?.reason && res.reason !== 'render_failed'
      ? res.reason
      : (firstFail?.reason ?? (isChannelErr ? 'needs_from_to_through' : 'render_failed'));
    const failMeta = {
      ...meta,
      barsAvailable: effBars,
      drawn: common.drawn,
      rendered: common.rendered,
      verified: false,
      phoneRenderConfirmed: false,
    };
    return failData(errCode, {
      ...common,
      ok: false,
      tool,
      verified: false,
      phoneRenderConfirmed: false,
      verification,
      objects,
      failedIndex: res?.failedIndex ?? firstFail?.index ?? null,
      reason,
      field: res?.field ?? firstFail?.field ?? null,
      failures: res?.failures ?? [],
      ...(res?.hint || firstFail?.hint ? { hint: res?.hint ?? firstFail.hint } : {}),
      ...(res?.example || firstFail?.example ? { example: res?.example ?? firstFail.example } : {}),
    }, failMeta, warnings);
  }

  const { base64: _b64, mimeType: _mime, bytes: _bytes, ok: _ok, drawn: _d, rendered: _r, symbol: _s, timeframe: _tf, warnings: _w, processed: _p, skipped: _sk, summary: _sum, verified: _v, phoneRenderConfirmed: _prc, ...extraFields } = res ?? {};
  const payload = {
    ...extraFields,
    ...common,
    tool,
    verified,
    phoneRenderConfirmed,
    ...(verification ? { verification } : {}),
    ...(objects.length ? { objects } : {}),
    ...(noPattern ? { reason: 'no_pattern' } : {}),
    ...(res?.summary ? { summary: res.summary } : {}),
    ...(res?.failures?.length ? { failures: res.failures } : {}),
    ...(Number.isFinite(res?.failed) ? { failed: res.failed } : {}),
    ...(Array.isArray(res?.ids) ? { ids: res.ids } : {}),
    ...(Array.isArray(res?.newIds) ? { newIds: res.newIds } : {}),
    ...(typeof res?.replace === 'boolean' ? { replace: res.replace, appended: res.appended } : {}),
    ...(res?.zones ? { zones: res.zones } : {}),
    ...(res?.plan ? { plan: res.plan } : {}),
  };
  const finalMeta = {
    ...meta,
    barsAvailable: effBars,
    drawn: common.drawn,
    rendered: common.rendered,
    verified,
    phoneRenderConfirmed,
    note: verified
      ? 'Nesneler aynı karede ekrana çizildi (verified:true = "çizildi"; seviye doğruluğu ölçülmedi).'
      : (noPattern
        ? 'Bu zaman diliminde çizilecek desen bulunamadı (no_pattern).'
        : `Kısmi başarı: ${common.rendered ?? 0} nesne çizildi, bazı öğeler görünür alan dışında kaldı (failures[] ve objects[] içinde).`),
  };
  return okData(payload, finalMeta, warnings);
};

async function executeToolRaw(name, args = {}, ctx = {}) {
  const { phoneStatus, role = 'full', fetchFn = null, getProposalResult = null } = ctx;
  let { phoneCall } = ctx;
  const rawPhoneCall = phoneCall;
  if (typeof rawPhoneCall === 'function') {
    phoneCall = async (...callArgs) => {
      const result = await rawPhoneCall(...callArgs);
      const proposal = proposalPayloadOf(result);
      if (proposal) throw new ProposalEnvelopeSignal(proposal);
      return result;
    };
  }
  const spec = MCP_TOOLS.find((t) => t.name === name);
  if (!spec) return failEnvelope(`Bilinmeyen araç: ${name}`, { tool: name });
  // Telefon köprüsü (okuma dahil: ekran görüntüsü/takip listesi) yalnızca tam yetkili MCP_TOKEN ile açılır.
  if (role !== 'full' && (spec.group === 'phone' || spec.mutating)) {
    return failEnvelope(`Bu araç (${name}) tam yetkili MCP_TOKEN ister. READONLY_TOKEN ile çağrılamaz.`, { tool: name });
  }

  if (name === 'get_proposal_status') {
    const proposalId = String(args.proposalId ?? '').trim();
    if (!proposalId) return failData('proposalId gerekli.', { tool: name, code: 'invalid_value' });
    if (typeof getProposalResult !== 'function') return failData('async proposal kanalı desteklenmiyor.', { tool: name, code: 'approval_unsupported' });
    try {
      const result = await getProposalResult(proposalId);
      const payload = proposalPayloadOf(result);
      if (!payload || String(payload.proposalId) !== String(proposalId)) {
        return failData('Proposal korelasyonu doğrulanamadı.', { tool: name, code: 'proposal_invalid' });
      }
      const mutationError = proposalMutationError(payload);
      if (mutationError) {
        const unsuccessful = UNSUCCESSFUL_TERMINAL_STATUSES.has(payload.status);
        return failData(
          unsuccessful
            ? `Proposal ${payload.status} olarak tamamlandı; kalıcı değişiklik başarı olarak sayılmaz.`
            : 'Proposal mutation durumu doğrulanamadı.',
          {
            tool: name, code: mutationError, status: payload.status, proposalId,
            commandId: payload.commandId ?? null, mutationApplied: false,
            errorInfo: errorContract(mutationError),
            render: {
              status: unsuccessful ? `proposal_${payload.status}` : 'proposal_unconfirmed',
              drawn: 0, rendered: 0, verifiedAll: false,
            },
          },
        );
      }
      const partial = payload?.partial === true || payload?.result?.partial === true;
      return {
        ...okData({
          ...payload,
          ...(partial ? { partial: true } : {}),
        }, {
          source: 'Borsam Telefon Proposal Kanalı', proposalId,
          approvalProtocol: '2026-12-27.1', ...(partial ? { partial: true } : {}),
        }),
        proposalStatus: true,
      };
    } catch (e) {
      return failData(e?.message || String(e), { tool: name, code: e?.code ?? 'proposal_not_found' });
    }
  }

  const mOpts = { phoneCall, fetchFn };
  // BOR-01: timeframe kullanan tüm araçlarda sıkı doğrulama (sessiz varsayılan yok).
  let tfRequested = null;
  if (TF_TOOLS.has(name)) {
    const g = timeframeGuard(args);
    if (!g.ok) return failData(g.error, g.extra, { symbol: args.symbol ?? null, timeframeRequested: args.timeframe ?? null });
    tfRequested = g.requested;
    args = { ...args, timeframe: g.tf };
  }
  // v7.6: geçmişte analiz (asOf). Kesme TEMİZ KAPANMIŞ seride yapılır — gelecek bar motora girmez (look-ahead yok).
  const asOfError = (msg) => { const e = new Error(msg); e.code = 'invalid_value'; return e; };
  const resolveAsOfIndex = (cleanBars, args) => {
    if (!cleanBars.length) return null;
    if (args?.asOfTime != null) {
      const t = typeof args.asOfTime === 'number' ? args.asOfTime : Date.parse(args.asOfTime);
      if (!Number.isFinite(t)) throw asOfError('asOfTime geçersiz (ISO tarih veya epoch ms verin).');
      let idx = -1;
      for (let i = 0; i < cleanBars.length; i++) { if (cleanBars[i].time <= t) idx = i; else break; }
      if (idx < 0) throw asOfError('asOfTime, çekilen serinin ilk barından eski.');
      return idx;
    }
    if (args?.asOfBar != null) {
      const bi = Number(args.asOfBar);
      if (!Number.isInteger(bi) || bi < 0) throw asOfError('asOfBar negatif olmayan tam sayı olmalı.');
      if (bi >= cleanBars.length) throw asOfError(`asOfBar ${bi}, temiz bar sayısını (${cleanBars.length}) aşıyor; asOfTime ile veya daha derin istekle deneyin.`);
      return bi;
    }
    return null;
  };
  // DENETİM 2027-01-01 (W11): "sessiz boş seri" kapandı.
  // Yahoo/TV köprüsü HTTP 429, çöp gövde veya 5xx döndüğünde toBars() boş dizi
  // üretiyor, araçlar bunu `ok:true` + `barsAvailable:0` + `error:null` ile
  // DÖNDÜRÜYORDU. Dışarıdaki ajan bunu "analiz yapıldı, destek/direnç/trend yok"
  // diye okur — yani veri yokluğunu piyasa gerçeği gibi sunar (S1 ihlali).
  // Boş seri artık tanımlı hatadır: data_unavailable (retryable) — kullanıcıya
  // "veri alınamadı" dedirten tek doğru yol budur.
  const noDataError = (asset, tf, reason = 'empty_series') => {
    const err = new Error(
      `${asset?.id ?? 'varlık'} için ${tf} diliminde kullanılabilir bar alınamadı (veri kaynağı boş veya okunaksız yanıt verdi).`,
    );
    err.code = 'data_unavailable';
    err.reason = reason;
    return err;
  };

  const analyzeFor = async (symbol, timeframe, args = {}) => {
    const hasAsOf = args?.asOfBar != null || args?.asOfTime != null;
    let fetchLimit = ANALYSIS_LIMIT;
    if (args?.asOfTime != null) fetchLimit = barsCapFor(timeframe);
    else if (Number.isFinite(Number(args?.asOfBar))) {
      fetchLimit = Math.min(barsCapFor(timeframe), Math.max(ANALYSIS_LIMIT, Math.round(Number(args.asOfBar)) + 30));
    }
    const { asset, tf, bars } = await getBars(symbol, timeframe, fetchLimit, mOpts);
    const fullClean = cleanTail(analysisBars(bars, tf, asset.market === 'BIST'));
    if (!bars.length || !fullClean.bars.length) {
      // W11: ham seri boşsa ya da yer tutucular atılınca hiçbir bar kalmıysa
      // analiz üretmeyiz — "veri yok" dürüst cevabı, boş analizden iyidir.
      throw noDataError(asset, tf, bars.length ? 'no_closed_bars' : 'empty_series');
    }
    const idx = hasAsOf ? resolveAsOfIndex(fullClean.bars, args) : null;
    if (idx == null) return { asset, tf, bars: fullClean.bars, clean: fullClean, rawBars: bars, asOfInfo: null };
    const sliced = fullClean.bars.slice(0, idx + 1);
    const clean = { ...fullClean, bars: sliced };
    const asOfInfo = {
      barIndex: idx,
      barTime: new Date(sliced.at(-1).time).toISOString(),
      closeTime: new Date(barCloseEstimate(sliced.at(-1).time, tf, asset.market === 'BIST')).toISOString(),
      barsExcludedAfter: fullClean.bars.length - sliced.length,
      requested: { asOfBar: args.asOfBar ?? null, asOfTime: args.asOfTime ?? null },
    };
    clean.asOfInfo = asOfInfo;
    return { asset, tf, bars: sliced, clean, rawBars: bars, asOfInfo };
  };
  const warnSynthetic = (clean) => clean.syntheticBarsExcluded
    ? [`${clean.syntheticBarsExcluded} adet sıfır hacimli yer tutucu bar göstergelerden çıkarıldı.`] : [];

  try {
    if (name === 'search_assets') {
      return okData({ results: searchAssets(args.query, args.limit) }, { source: 'Borsam varlık kataloğu', delayed: false });
    }
    if (name === 'get_agent_contract') {
      return okData(agentContract({ tools: MCP_TOOLS, origin: ctx.origin ?? null }), { source: 'Borsam ajan sözleşmesi', delayed: false });
    }
    if (name === 'get_session_digest') {
      const d = sessionDigest(ctx.sessionId ?? 'local');
      const lim = Number.isFinite(Number(args.limit)) ? Math.min(50, Math.max(1, Number(args.limit))) : 20;
      d.recent = d.recent.slice(0, lim);
      d.note = 'Bu özet yalnızca Worker isolate belleğindeki oturum defterinden gelir; gizli veri içermez.';
      return okData(d, { source: 'Borsam ajan oturum defteri', delayed: false });
    }
    if (name === 'get_data_health') {
      // v7.5.0: "bu veriyle konuşabilir miyim" sorusunun dürüst yanıtı; sayı üretmez.
      if (!String(args.symbol ?? '').trim()) {
        return failData('symbol gerekli.', {
          tool: name, code: 'invalid_value', reason: 'missing_symbol',
          errorInfo: errorContract('invalid_value'),
          hint: 'Ör: {"symbol":"THYAO","timeframe":"D"}',
        });
      }
      let fetched;
      try {
        fetched = await getBars(args.symbol, args.timeframe, ANALYSIS_LIMIT, mOpts);
      } catch (e) {
        return failData(e?.message || 'Veri alınamadı.', {
          tool: name, code: 'data_unavailable', reason: 'data_unavailable',
          errorInfo: errorContract('data_unavailable'),
          hint: 'Sembolü search_assets ile doğrulayın; sorun sürerse telefon köprüsü/Yahoo erişimini kontrol edin.',
        }, { symbol: String(args.symbol ?? '').toUpperCase() });
      }
      const { asset, tf, bars, source = 'yahoo', cacheHit = false, cacheAgeMs = 0 } = fetched;
      const isBist = asset.market === 'BIST';
      const synthetic = bars.filter(isSyntheticBar).length;
      const real = bars.filter((b) => !isSyntheticBar(b));
      const clean = cleanTail(closedBars(real, tf, Date.now(), isBist));
      const used = clean.bars;
      const span = used.length > 1 ? barSpanMs(used) : spanFromTf(tf);
      const gaps = [];
      for (let i = 1; i < real.length; i++) {
        const d = real[i].time - real[i - 1].time;
        if (d > span * 1.8) gaps.push({ after: new Date(real[i - 1].time).toISOString(), gapMs: d, missingBars: Math.max(1, Math.round(d / span) - 1) });
      }
      const volBars = real.slice(-20);
      const volAvailable = volBars.filter((b) => (b.volume ?? 0) > 0).length;
      const now = Date.now();
      const lastBar = used.at(-1) ?? real.at(-1) ?? null;
      const fresh = computeFreshness({
        now,
        deviceClock: new Date(now).toISOString(),
        chartClock: lastBar ? new Date(barCloseEstimate(lastBar.time, tf, isBist)).toISOString() : null,
        barSpanMs: span,
        timeframe: tf,
        isBist,
        marketStatus: bistStatus(new Date(now)),
      });
      const caveats = [];
      let reliability = 100;
      if (used.length < 60) {
        reliability -= 45;
        caveats.push(`Yalnız ${used.length} temiz bar var; göstergeler için en az 60 bar gerekir.`);
      } else if (used.length < 120) {
        reliability -= 12;
        caveats.push(`${used.length} bar var; uzun vadeli göstergeler (EMA200) hesaplanamaz.`);
      }
      if (synthetic > 0) {
        reliability -= Math.min(25, synthetic * 2);
        caveats.push(`${synthetic} yer tutucu (sıfır hacimli) bar göstergelerden çıkarıldı.`);
      }
      if (volAvailable < Math.min(10, volBars.length)) {
        reliability -= 25;
        caveats.push('Hacim verisi eksik: hacim teyidi yapılamaz, skor 85 ile sınırlanır.');
      }
      if (gaps.length) {
        reliability -= Math.min(20, gaps.length * 4);
        caveats.push(`${gaps.length} bar boşluğu var (en büyüğü ${gaps[0].missingBars} bar); seans tatili veya veri kesintisi olabilir.`);
      }
      if (fresh.stale) {
        reliability -= 30;
        caveats.push(`Veri bayat: ${fresh.staleReason === 'device_clock_skew' ? 'cihaz saati sapması' : 'son bar çok eski'}.`);
      }
      if (source === 'phone') caveats.push('Bulut Yahoo erişimi engellendi; veri bağlı telefondan aktarıldı (ek gecikme olabilir).');
      reliability = Math.max(0, Math.min(100, reliability));
      const analyzable = used.length >= 60 && reliability >= 40;
      // Yetersiz veri asla "yüksek/orta güven" diye etiketlenmez.
      const level = !analyzable ? 'low' : reliability >= 80 ? 'high' : reliability >= 55 ? 'medium' : 'low';
      return okData({
        symbol: asset.id, name: asset.name, timeframe: tf, timeframeRequested: tfRequested,
        source, cacheHit, cacheAgeMs,
        bars: {
          raw: bars.length,
          clean: used.length,
          returned: real.length,
          syntheticExcluded: synthetic,
          firstBarTime: used.length ? new Date(used[0].time).toISOString() : null,
          lastBarTime: lastBar ? new Date(lastBar.time).toISOString() : null,
          expectedSpanMs: span,
        },
        volume: { availableLast20: volAvailable, considered: volBars.length, complete: volAvailable >= Math.min(10, volBars.length) },
        gaps: { count: gaps.length, items: gaps.slice(0, 5) },
        freshness: {
          asOf: lastBar ? new Date(barCloseEstimate(lastBar.time, tf, isBist)).toISOString() : null,
          ageMs: fresh.ageMs, stale: fresh.stale, staleReason: fresh.staleReason,
          maxExpectedAgeMs: fresh.maxExpectedAgeMs, marketOpen: fresh.marketOpen,
        },
        reliability: { score: reliability, level, caveats },
        analyzable,
        verdict: analyzable
          ? `Veri analiz için yeterli (güven: ${level}).`
          : 'Veri yetersiz: sayısal yorum yapılmamalı, önce caveats[] giderilmeli.',
        meta: analysisMeta(used, {
          tf, clean, isBist,
          extra: { source, barsAvailable: used.length, dataSource: source, cacheHit, cacheAgeMs },
        }),
      }, { symbol: asset.id, timeframe: tf, source: 'Borsam veri sağlığı denetimi', barsAvailable: used.length });
    }
    if (name === 'get_market_status') {
      const st = await phoneStatus();
      const aa = activeAssetOf(st);
      const phoneInfo = {
        ...st,
        activeSymbol: aa.symbol,
        activeTimeframe: aa.timeframe,
        barsAvailable: aa.barsAvailable,
        workerVersion: WORKER_VERSION,
        appVersion: APP_VERSION,
        build: APP_BUILD,
        schemaVersion: SCHEMA_VERSION,
      };
      return okData({
        ...versionInfo(),
        minCompatAppVersion: MIN_COMPAT_APP_VERSION,
        bist: bistStatus(),
        phone: phoneInfo,
        note: 'Yatırım tavsiyesi değildir.',
      }, { source: 'BIST seans takvimi', delayed: false });
    }
    if (name === 'get_quote') return okData(await getQuote(args.symbol, mOpts));
    if (name === 'get_candles') {
      const parseWin = (v) => {
        if (v == null || v === '') return null;
        const t = typeof v === 'number' ? v : Date.parse(v);
        return Number.isFinite(t) ? t : Number.NaN;
      };
      const winFrom = parseWin(args.from), winTo = parseWin(args.to);
      if (Number.isNaN(winFrom) || Number.isNaN(winTo)) {
        return failData('from/to geçersiz (ISO tarih veya epoch ms verin).', { tool: name, code: 'invalid_value', reason: 'bad_window' });
      }
      if (winFrom != null && winTo != null && winFrom >= winTo) {
        return failData('from, to alanından küçük olmalı.', { tool: name, code: 'invalid_value', reason: 'bad_window' });
      }
      const { asset, tf, bars, window } = await getBars(args.symbol, args.timeframe, args.limit, { ...mOpts, fromMs: winFrom, toMs: winTo });
      // DENETİM 2027-01-01 (W11): pencere istenmemişken boş seri = veri hatası.
      // (Açık from/to penceresi boş dönebilir — "o aralıkta bar yok" meşru bir sonuçtur.)
      if (!bars.length && winFrom == null && winTo == null) throw noDataError(asset, tf, 'empty_series');
      const clean = cleanTail(bars);
      return okData({
        symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested,
        count: bars.length,
        // BOR-13: barsAvailable üç anlama geliyordu; her anlam ayrı alanda.
        barsAvailable: bars.length,
        barsAvailableMeaning: 'seriesLength',
        returned: bars.length,
        seriesLength: bars.length,
        loadedBars: null,
        candles: bars,
        // v7.6: istenen pencere ve Yahoo kırpması (varsa) dürüstçe bildirilir.
        window: window ? {
          from: new Date(window.fromMs).toISOString(),
          to: new Date(window.toMs).toISOString(),
          requestedFrom: winFrom != null ? new Date(winFrom).toISOString() : null,
          requestedTo: winTo != null ? new Date(winTo).toISOString() : null,
        } : null,
        windowClamped: Boolean(window && winFrom != null && bars.length && bars[0].time > winFrom),
        // BOR-24: bulut serisinin sınırları (telefon bar indeksiyle karıştırılmasın).
        series: {
          source: 'cloud', barIndexBase: 'cloud', timeframe: tf,
          barsAvailable: bars.length, returned: bars.length,
          firstBarTime: bars.length ? new Date(bars[0].time).toISOString() : null,
          lastBarTime: bars.length ? new Date(bars.at(-1).time).toISOString() : null,
        },
        meta: seriesMeta(bars, { tf, clean, returnedBars: bars.length, isBist: asset.market === 'BIST', seriesLimit: null, cleanTailAppliedOverride: false, extra: { barsAvailable: bars.length, cleanTailApplied: Boolean(clean.cleanTailApplied) } }),
      }, {}, clean.syntheticBarsExcluded ? [`${clean.syntheticBarsExcluded} adet sıfır hacimli yer tutucu bar tespit edildi; göstergeler bunları kullanmaz.`] : []);
    }
    // Tüm teknik analiz araçları aynı kapanmış, yer tutuculardan arındırılmış 220 mumluk seriyi kullanır.
    const analyze = () => analyzeFor(args.symbol, args.timeframe, args);
    if (name === 'get_scorecard') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const sc = scorecard(bars);
      const hamDashboard = hamDashboardFor(bars);
      return okData(
        { symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, scorecard: sc, hamDashboard, meta: analysisMeta(clean.bars, { tf, clean, rawBars, scorecard: sc, isBist: asset.market === 'BIST' }) },
        {}, warnSynthetic(clean),
      );
    }
    if (name === 'get_support_resistance') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const z = zoneSet(bars, { tf });
      return okData({
        symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length,
        zones: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches, zoneId: x.zoneId })),
        zonesFrom: z.zonesFrom, barsUsed: z.barsUsed,
        // v7.5.1: asOf diğer analiz araçlarıyla aynı kaynaktan (son barın kapanışı) gelir.
        asOf: bars.length ? new Date(barCloseEstimate(bars.at(-1).time, tf, asset.market === 'BIST')).toISOString() : z.asOf,
        asOfConvention: asset.market === 'BIST' ? 'bist_session_close' : 'bar_close',
        meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }),
      }, {}, warnSynthetic(clean));
    }
    if (name === 'get_structure') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, structure: structure(bars), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_fvg') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const g = fairValueGaps(bars, { max: 4 });
      return okData({ symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, fvg: g.map((z) => ({ up: z.up, low: round(z.low), high: round(z.high), time: z.time })), fvgMeta: { limit: 4, returned: g.length }, meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_order_blocks') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, orderBlocks: orderBlocks(bars, { perSide: 2 }).map((z) => ({ up: z.up, low: round(z.low), high: round(z.high), time: z.time })), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_patterns') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, patterns: patterns(bars), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_fibonacci') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, fibonacci: fibonacci(bars), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_trendlines') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, trendLines: trendLines(bars), channel: channel(bars), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_full_analysis') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const fvg = fairValueGaps(bars, { max: 4 });
      const sc = scorecard(bars);
      const hamDashboard = hamDashboardFor(bars);
      const z = zoneSet(bars, { tf });
      return okData({
        symbol: asset.id, name: asset.name, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, bist: bistStatus(),
        facts: facts(bars, { asOfMs: bars.length ? barCloseEstimate(bars.at(-1).time, tf, asset.market === 'BIST') : undefined }), scorecard: sc, hamDashboard,
        zones: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches, zoneId: x.zoneId })),
        supportResistance: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches, zoneId: x.zoneId })),
        zonesFrom: z.zonesFrom, barsUsed: z.barsUsed,
        asOf: bars.length ? new Date(barCloseEstimate(bars.at(-1).time, tf, asset.market === 'BIST')).toISOString() : null,
        asOfConvention: asset.market === 'BIST' ? 'bist_session_close' : 'bar_close',
        structure: structure(bars),
        fvg: fvg.map((x) => ({ up: x.up, low: round(x.low), high: round(x.high) })),
        fvgMeta: { limit: 4, returned: fvg.length },
        orderBlocks: orderBlocks(bars, { perSide: 2 }).map((x) => ({ up: x.up, low: round(x.low), high: round(x.high) })),
        patterns: patterns(bars), fibonacci: fibonacci(bars),
        disclaimer: 'Veriler gecikmelidir; yatırım tavsiyesi değildir.',
        meta: analysisMeta(bars, { tf, clean, rawBars, scorecard: sc, isBist: asset.market === 'BIST' }),
      }, {}, warnSynthetic(clean));
    }
    // ---------- v7.6: geçmiş testi + ölçüm + kesişim ----------
    if (name === 'test_signal' || name === 'get_indicator_series' || name === 'measure' || name === 'get_confluence') {
      if (!String(args.symbol ?? '').trim()) {
        return failData('symbol gerekli.', {
          tool: name, code: 'invalid_value', reason: 'missing_symbol',
          errorInfo: errorContract('invalid_value'),
          hint: 'Ör: {"symbol":"THYAO","timeframe":"D"}',
        });
      }
    }
    if (name === 'test_signal') {
      const { asset, tf, bars: raw } = await getBars(args.symbol, args.timeframe, args.limit ?? 800, mOpts);
      const clean = cleanTail(closedBars(raw, tf, Date.now(), asset.market === 'BIST'));
      let result;
      try {
        result = runSignalTest(clean.bars, { rule: args.rule, horizonBars: args.horizonBars, direction: args.direction });
      } catch (e) {
        return failData(e?.message || 'Kural geçersiz.', {
          tool: name, code: 'signal_rule_invalid', reason: 'signal_rule_invalid',
          errorInfo: errorContract('signal_rule_invalid'),
          variables: SIGNAL_VARIABLES, templates: Object.keys(SIGNAL_TEMPLATES),
          hint: 'Şablon adı verin ya da değişkenler içinden ifade yazın (ör. \"cross(close, ema50) AND rsi14 < 70\").',
        }, { symbol: asset.id, timeframe: tf });
      }
      const sc = scorecard(clean.bars);
      return okData({
        symbol: asset.id, name: asset.name, timeframe: tf, timeframeRequested: tfRequested,
        barsAvailable: clean.bars.length,
        ...result,
        asOf: clean.bars.length ? new Date(barCloseEstimate(clean.bars.at(-1).time, tf, asset.market === 'BIST')).toISOString() : null,
        asOfConvention: asset.market === 'BIST' ? 'bist_session_close' : 'bar_close',
        meta: analysisMeta(clean.bars, { tf, clean, scorecard: sc, isBist: asset.market === 'BIST' }),
      }, {}, warnSynthetic(clean));
    }
    if (name === 'get_indicator_series') {
      const requested = (Array.isArray(args.indicators) && args.indicators.length ? args.indicators : ['rsi14', 'ema50', 'macd', 'atr14']).map(String);
      const invalid = requested.filter((x) => !SIGNAL_VARIABLES.includes(x));
      if (invalid.length) {
        return failData(`Bilinmeyen indikatör: ${invalid.join(', ')}.`, {
          tool: name, code: 'invalid_value', reason: 'unknown_indicator', allowed: SIGNAL_VARIABLES,
          hint: 'indicators listesinden seçin.',
        });
      }
      const { asset, tf, bars: raw } = await getBars(args.symbol, args.timeframe, args.limit ?? 500, mOpts);
      const clean = cleanTail(closedBars(raw, tf, Date.now(), asset.market === 'BIST'));
      const bars = clean.bars;
      const series = buildSeries(bars);
      const tailN = Math.min(250, Math.max(5, Math.round(Number(args.tail) || 50)));
      const out = {};
      for (const key of requested) {
        const vals = series[key] ?? [];
        const finite = vals.filter((v) => v != null && Number.isFinite(v));
        const tailIdx = [];
        for (let i = vals.length - 1; i >= 0 && tailIdx.length < tailN; i--) {
          if (vals[i] != null && Number.isFinite(vals[i])) tailIdx.push(i);
        }
        tailIdx.reverse();
        out[key] = {
          last: vals.at(-1) != null && Number.isFinite(vals.at(-1)) ? round(vals.at(-1)) : null,
          min: finite.length ? round(Math.min(...finite)) : null,
          max: finite.length ? round(Math.max(...finite)) : null,
          tail: tailIdx.map((i) => ({ time: new Date(bars[i].time).toISOString(), value: round(vals[i]) })),
          divergence: divergenceOf(bars, vals),
        };
      }
      return okData({
        symbol: asset.id, name: asset.name, timeframe: tf, timeframeRequested: tfRequested,
        barsAvailable: bars.length, tail: tailN, indicators: out,
        asOf: bars.length ? new Date(barCloseEstimate(bars.at(-1).time, tf, asset.market === 'BIST')).toISOString() : null,
        asOfConvention: asset.market === 'BIST' ? 'bist_session_close' : 'bar_close',
        note: 'Değerler bulut motorundan hesaplanır; native grafik indikatörünün sayı değeri okunamaz.',
        meta: analysisMeta(bars, { tf, clean, isBist: asset.market === 'BIST' }),
      }, {}, warnSynthetic(clean));
    }
    if (name === 'measure') {
      const needBar = Math.max(Number(args.from?.bar ?? args.from?.index ?? 0) || 0, Number(args.to?.bar ?? args.to?.index ?? 0) || 0);
      const lim = Math.min(barsCapFor(args.timeframe), Math.max(Number(args.limit) || 800, needBar + 30));
      const { asset, tf, bars: raw } = await getBars(args.symbol, args.timeframe, lim, mOpts);
      const clean = cleanTail(closedBars(raw, tf, Date.now(), asset.market === 'BIST'));
      let m;
      try {
        m = signalMeasureMove(clean.bars, { from: args.from, to: args.to });
      } catch (e) {
        return failData(e?.message || 'Ölçüm yapılamadı.', {
          tool: name, code: 'invalid_value', reason: 'measure_failed',
          errorInfo: errorContract('invalid_value'),
          barsAvailable: clean.bars.length,
          hint: 'from/to için {bar, price?} veya {time, price?} verin; bar indeksi bu seridedir (seriesBase sınırlarına bakın).',
        }, { symbol: asset.id, timeframe: tf });
      }
      return okData({
        symbol: asset.id, name: asset.name, timeframe: tf, timeframeRequested: tfRequested,
        barsAvailable: clean.bars.length,
        seriesBase: {
          barIndexBase: 'cloud-clean',
          firstBarTime: clean.bars.length ? new Date(clean.bars[0].time).toISOString() : null,
          lastBarTime: clean.bars.length ? new Date(clean.bars.at(-1).time).toISOString() : null,
        },
        ...m,
        asOf: clean.bars.length ? new Date(barCloseEstimate(clean.bars.at(-1).time, tf, asset.market === 'BIST')).toISOString() : null,
        asOfConvention: asset.market === 'BIST' ? 'bist_session_close' : 'bar_close',
        meta: analysisMeta(clean.bars, { tf, clean, isBist: asset.market === 'BIST' }),
      }, {}, warnSynthetic(clean));
    }
    if (name === 'get_confluence') {
      const rawTfs = Array.isArray(args.timeframes) && args.timeframes.length ? args.timeframes : ['D', '60', '15'];
      const tfs = [];
      for (const x of rawTfs.slice(0, 5)) {
        const r = resolveTf(x);
        if (!r) {
          return failData(`Geçersiz zaman dilimi: ${x}`, {
            tool: name, code: 'invalid_timeframe', reason: 'invalid_enum', field: 'timeframes',
            value: String(x), allowed: ALLOWED_TIMEFRAMES,
          }, { symbol: String(args.symbol ?? '').toUpperCase() });
        }
        if (!tfs.includes(r)) tfs.push(r);
      }
      const perTimeframe = [];
      const zonesByTf = [];
      let mainAsset = null;
      let firstAn = null;
      for (const tf of tfs) {
        const an = await analyzeFor(args.symbol, tf);
        if (!firstAn) firstAn = an;
        mainAsset = an.asset;
        const z = zoneSet(an.bars, { tf });
        const sc = scorecard(an.bars);
        const alignment = sc && sc.score >= 55 ? 'bullish' : sc && sc.score <= 45 ? 'bearish' : 'neutral';
        perTimeframe.push({
          timeframe: tf, barsAvailable: an.bars.length,
          score: sc?.score ?? null, scoreLabel: sc?.label ?? null, alignment,
          zones: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches, zoneId: x.zoneId })),
        });
        zonesByTf.push({ tf, zones: z.zones });
      }
      const clusters = confluenceClusters(zonesByTf);
      const counts = {};
      for (const p of perTimeframe) counts[p.alignment] = (counts[p.alignment] ?? 0) + 1;
      const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      const multi = clusters.filter((c) => c.tfCount > 1);
      return okData({
        symbol: mainAsset?.id ?? String(args.symbol ?? '').toUpperCase(),
        name: mainAsset?.name ?? null,
        timeframes: tfs,
        perTimeframe,
        clusters,
        multiTfClusters: multi.length,
        strongestCluster: multi[0] ?? null,
        alignmentSummary: { counts, dominant, note: 'Skor >=55 bullish, <=45 bearish sayılır; bu bir hesaplayıcı özetidir, yatırım tavsiyesi değildir.' },
        asOf: firstAn?.bars.length ? new Date(barCloseEstimate(firstAn.bars.at(-1).time, firstAn.tf, mainAsset?.market === 'BIST')).toISOString() : null,
        asOfConvention: mainAsset?.market === 'BIST' ? 'bist_session_close' : 'bar_close',
        meta: firstAn ? analysisMeta(firstAn.bars, { tf: firstAn.tf, clean: firstAn.clean, rawBars: firstAn.rawBars, isBist: mainAsset?.market === 'BIST' }) : {},
      }, { source: 'Borsam çoklu-TF bölge motoru' });
    }

    if (name === 'scan_bist') {
      // BOR-02/BOR-03/BOR-31: universe + preset + filtreler sıkı doğrulanır (sessiz varsayılan yok).
      const req = validateScanRequest({ universe: args.universe, preset: args.preset, filters: args });
      if (!req.ok) return failData('Tarama parametreleri geçersiz.', { ...req.error, tool: 'scan_bist' });
      const scan = await scanBist(req.universe.id, { ...args, preset: req.preset }, { ...mOpts, timeframe: args.timeframe });
      if (scan?.ok === false) return failData('Tarama çalıştırılamadı.', { ...scan, tool: 'scan_bist' });
      const scanWarnings = [...(scan.warnings ?? [])];
      return okData({ ...scan, timeframeRequested: tfRequested }, scan.meta ?? {}, scanWarnings);
    }
    if (name === 'get_phone_status') {
      const relaySt = await phoneStatus();
      let deviceSt = null;
      if (relaySt?.phoneConnected && typeof phoneCall === 'function') {
        deviceSt = await phoneCall('get_phone_status', {}, 6_000).catch(() => null);
      }
      const aa = activeAssetOf(relaySt);
      const dAa = activeAssetOf(deviceSt);
      const merged = {
        ...relaySt,
        ...(deviceSt && typeof deviceSt === 'object' ? deviceSt : {}),
        phoneConnected: Boolean(relaySt?.phoneConnected),
        phoneForeground: deviceSt?.foreground ?? relaySt?.phoneForeground ?? false,
        activeSymbol: dAa.symbol ?? aa.symbol,
        activeTimeframe: dAa.timeframe ?? aa.timeframe ?? 'D',
        barsAvailable: dAa.barsAvailable ?? aa.barsAvailable ?? 0,
        ...versionInfo(),
        phoneAppVersion: deviceSt?.appVersion ?? relaySt?.appVersion ?? null,
        phoneBuild: deviceSt?.build ?? relaySt?.build ?? null,
        phoneSchemaVersion: deviceSt?.schemaVersion ?? relaySt?.schemaVersion ?? null,
        rttMs: deviceSt?.rttMs ?? relaySt?.lastRttMs ?? null,
        clockSkewMs: deviceSt?.clockSkewMs ?? relaySt?.lastClockSkewMs ?? null,
      };
      return okData(merged, { source: 'Borsam Telefon Köprüsü', delayed: false, barsAvailable: merged.barsAvailable });
    }

    // ---------- Telefon köprüsü araçları ----------
    if (name === 'capture_chart_image') {
      const res = await phoneCall('capture_chart_image', args, 20_000);
      if (typeof res?.base64 === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(res.base64) && res.base64.length <= 4 * 1024 * 1024 * 4 / 3) {
        const now = Date.now();
        const deviceMs = res.deviceClock && Number.isFinite(Date.parse(res.deviceClock)) ? Date.parse(res.deviceClock) : null;
        const chartMs = res.chartClock && Number.isFinite(Date.parse(res.chartClock)) ? Date.parse(res.chartClock) : null;
        const sym = res.symbol ?? null;
        const tf = normTf(res.timeframe ?? 'D');
        // BOR-22: barSpanMs eksikse zaman diliminden türet (eski sabit 15 dk varsayılanı çok gevşekti).
        const spanMs = Number.isFinite(Number(res.barSpanMs)) && Number(res.barSpanMs) > 0 ? Number(res.barSpanMs) : spanFromTf(tf);
        const mkt = res.marketStatus ?? bistStatus(new Date(now));
        const isBist = typeof sym === 'string' ? sym.startsWith('BIST:') : true;
        const fresh = computeFreshness({
          now,
          deviceClock: res.deviceClock ?? res.capturedAt ?? null,
          chartClock: res.chartClock ?? null,
          barSpanMs: spanMs,
          timeframe: tf,
          isBist,
          marketStatus: mkt,
        });
        const ageMs = res.ageMs != null && Number.isFinite(Number(res.ageMs)) ? Number(res.ageMs) : fresh.ageMs;
        // BOR-22: yaş eşiği seans durumuna göre belirlenir; delayed:true + büyük ageMs artık "stale:false" demez.
        // Günlük/haftalık barlarda bayatlık computeFreshness'a bırakılır (kapalı seans + günlük bar bayat değildir).
        const isDailyTf = ['D', 'W', 'M'].includes(tf);
        const ageThresholdMs = Math.max(2 * spanMs, 60_000);
        const delayed = Boolean(res.delayed) || Boolean(mkt && mkt.open === false);
        const marketOpenNow = mkt ? mkt.open !== false : false;
        const ageStale = !isDailyTf && marketOpenNow && Number.isFinite(ageMs) && ageMs > ageThresholdMs;
        const stale = typeof res.stale === 'boolean' ? (res.stale || ageStale || fresh.stale) : (fresh.stale || ageStale);
        const staleReasons = [];
        if (fresh.staleReason === 'device_clock_skew') staleReasons.push('device_clock_skew');
        if (fresh.stale) staleReasons.push(fresh.staleReason || 'bar_age_exceeded');
        if (ageStale) staleReasons.push('age_exceeded');
        const staleReason = stale ? (res.staleReason ?? staleReasons[0] ?? 'age_exceeded') : null;
        const warnings = stale
          ? [staleReason === 'device_clock_skew'
            ? 'Cihaz saati sunucu saatiyle 5 sn’den fazla sapıyor; capture_chart_image yeniden çağrılmalı.'
            : `Grafik karesi bayat (ageMs ${Math.round(ageMs ?? 0)} > eşik ${Math.round(ageThresholdMs)}); capture_chart_image yeniden çağrılmalı.`]
          : [];
        const barsAvailable = Number.isFinite(Number(res.barsAvailable)) ? Number(res.barsAvailable) : null;
        const meta = {
          asOf: res.chartClock ?? res.asOf ?? null,
          fetchedAt: new Date(now).toISOString(),
          timezone: res.timezone ?? 'Europe/Istanbul',
          source: 'Borsam Telefon Grafik Köprüsü',
          scoringProfile: 'full-v1',
          ...versionInfo(),
          symbol: sym, timeframe: tf, barsAvailable, bytes: res.bytes,
          capturedAt: res.capturedAt ?? null,
          deviceClock: res.deviceClock ?? null,
          chartClock: res.chartClock ?? null,
          barSpanMs: spanMs,
          frameHash: res.frameHash ?? null,
          ageMs,
          deviceSkewMs: fresh.deviceSkewMs,
          absDeviceSkewMs: fresh.absDeviceSkewMs,
          bistOpen: fresh.bistOpen,
          marketStatus: mkt,
          stale,
          staleReason,
          ageThresholdMs: Math.round(ageThresholdMs),
          delayed,
          // BOR-26: kare metasına görünür aralık — çizim/temizleme sonrası pan-zoom kayması ölçülebilir.
          viewport: res.viewport ?? null,
        };
        const envelopeText = JSON.stringify({ ok: true, ...meta, data: meta, meta, _meta: meta, warnings, error: null });
        return {
          content: [
            { type: 'image', data: res.base64, mimeType: res.mimeType || 'image/jpeg' },
            { type: 'text', text: envelopeText },
          ],
        };
      }
      if (res?.base64) return failData('Ekran görüntüsü geçersiz veya 4 MiB sınırını aşıyor.');
      return okData(res, { source: 'Borsam Telefon Grafik Köprüsü' });
    }

    if (name === 'open_asset') {
      let res;
      try {
        res = await phoneCall('open_asset', args, 18_000);
      } catch (e) {
        if (/setTimeframe is not a function/i.test(e?.message ?? '')) {
          return okData({
            ok: true, symbol: args.symbol, timeframe: args.timeframe ?? null, timeframeApplied: false,
            barsAvailable: 0,
            warnings: ['Zaman dilimi uygulanamadı (setTimeframe desteklenmiyor); varlık açıldı.'],
          }, { source: 'Borsam Telefon Grafik Köprüsü' }, ['Zaman dilimi uygulanamadı (setTimeframe desteklenmiyor); varlık açıldı.']);
        }
        throw e;
      }
      const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
      const barsAvailable = Number.isFinite(Number(res?.barsAvailable)) ? Number(res.barsAvailable) : null;
      return okData({
        ok: res?.ok !== false,
        symbol: res?.symbol ?? args.symbol,
        timeframe: res?.timeframe ?? args.timeframe ?? null,
        timeframeApplied: res?.timeframeApplied ?? Boolean(args.timeframe && res?.timeframe === args.timeframe),
        barsAvailable,
        lastBarTime: res?.lastBarTime ?? null,
        warnings,
      }, { source: 'Borsam Telefon Grafik Köprüsü', barsAvailable }, warnings);
    }

    if (name === 'draw_layer') {
      const st = await phoneStatus().catch(() => ({}));
      const aa = activeAssetOf(st);
      const symArg = args.symbol ?? aa.symbol;
      const tfArg = normTf(args.timeframe ?? aa.timeframe ?? 'D');
      const layerKey = String(args.layer ?? '').toLowerCase();

      let bars = null;
      let sharedZones = null;
      let sharedPlan = null;
      let resolvedSym = symArg;
      let resolvedTf = tfArg;

      if (symArg && (layerKey === 'destek' || layerKey === 'clean' || layerKey === 'plan')) {
        try {
          const an = await analyzeFor(symArg, tfArg);
          bars = an.bars;
          resolvedSym = an.asset.id;
          resolvedTf = an.tf;
          const drawOpts = { minTouches: args.minTouches, maxDistancePct: args.maxDistancePct, color: args.color, semantic: args.semantic };

          if (layerKey === 'destek' || (layerKey === 'clean' && !(Array.isArray(args.exclude) && args.exclude.includes('destek')))) {
            // P1 (B1): get_full_analysis ile birebir aynı analyze() + zoneSet() bölgelerini hesapla!
            const z = zoneSet(bars, { ...drawOpts, tf: resolvedTf ?? tfArg });
            sharedZones = z.zones.map((x) => ({
              side: x.side, low: x.low, high: x.high, touches: x.touches, zoneId: x.zoneId,
            }));
          }
          if (layerKey === 'plan') {
            sharedPlan = tradePlan(bars);
            if (!sharedPlan.ok) {
              // P1: desen / yeterli mum yoksa render_failed DEĞİL temiz no_pattern dön!
              return okData({
                ok: true,
                verified: false,
                phoneRenderConfirmed: false,
                symbol: resolvedSym,
                timeframe: resolvedTf,
                layer: 'plan',
                barsAvailable: bars.length,
                drawn: 0,
                rendered: 0,
                reason: 'no_pattern',
                summary: sharedPlan.reason,
              }, { source: 'Borsam Telefon Grafik Köprüsü', barsAvailable: bars.length, verified: false, phoneRenderConfirmed: false });
            }
          }
        } catch { /* bulut bar çekilemezse telefon kendi verisiyle dener */ }
      }

      const phoneArgs = {
        ...args,
        ...(symArg ? { symbol: resolvedSym } : {}),
        ...(args.timeframe || aa.timeframe ? { timeframe: resolvedTf } : {}),
        ...(sharedZones ? { zones: sharedZones, sharedZones } : {}),
        ...(sharedPlan && sharedPlan.ok ? { sharedPlan } : {}),
      };
      const res = await phoneCall('draw_layer', phoneArgs, 18_000);
      const effBars = Number.isFinite(Number(res?.barsAvailable)) ? Number(res.barsAvailable) : (bars?.length ?? null);
      const stAfter = await phoneStatus().catch(() => ({}));
      const aaAfter = activeAssetOf(stAfter);
      const finalTf = res?.timeframe ?? resolvedTf ?? aaAfter.timeframe ?? null;
      const finalSym = res?.symbol ?? resolvedSym ?? aaAfter.symbol ?? null;

      // B1: destek/clean katmanında ortak bölge listesini yanıta ekle (0,01 TL / 0 temas tolerans).
      const enrichedRes = { ...res };
      if ((layerKey === 'destek' || layerKey === 'clean') && !Array.isArray(enrichedRes.zones) && Array.isArray(sharedZones)) {
        enrichedRes.zones = sharedZones;
      }
      if (layerKey === 'plan' && !enrichedRes.plan && sharedPlan?.ok) {
        enrichedRes.plan = {
          direction: sharedPlan.direction ?? (sharedPlan.target < sharedPlan.entry ? 'short' : 'long'),
          entry: round(sharedPlan.entry),
          stop: round(sharedPlan.stop),
          target: round(sharedPlan.target),
          rr: round(sharedPlan.rr),
          illustrative: true,
        };
      }
      return drawEnvelope(enrichedRes, {
        tool: 'draw_layer',
        args,
        symbol: finalSym,
        timeframe: finalTf,
        barsAvailable: effBars,
        meta: {
          source: 'Borsam Telefon Grafik Köprüsü',
          barsAvailable: effBars,
          ...(sharedZones ? { zonesSource: 'shared-zoneSet-v2' } : {}),
        },
      });
    }

    if (name === 'draw_custom_sketch') {
      const st = await phoneStatus().catch(() => ({}));
      const aa = activeAssetOf(st);
      const symArg = args.symbol ?? aa.symbol;
      const tfArg = normTf(args.timeframe ?? aa.timeframe ?? 'D');

      let bars = null;
      let resolvedTf = tfArg;
      if (symArg) {
        try {
          const an = await analyzeFor(symArg, tfArg);
          bars = an.rawBars;
          resolvedTf = an.tf;
        } catch { /* bar doğrulaması opsiyonel */ }
      }
      const barsAvailable = aa.barsAvailable ?? bars?.length ?? null;
      // v7.3.0: doğrulama TELEFONUN bar sayısıyla (barsAvailable), bulutun 220'lik penceresiyle değil.
      const check = validateSketch(args, bars, resolvedTf, aa.barsAvailable ?? null);
      if (check.failures.length) {
        const first = check.failures[0];
        const isChannel = first.reason === 'needs_from_to_through';
        return failData(isChannel ? 'needs_from_to_through' : 'render_failed', {
          tool: name,
          ok: false,
          verified: false,
          phoneRenderConfirmed: false,
          drawn: 0,
          rendered: 0,
          processed: check.processed,
          skipped: check.skipped,
          failedIndex: first.index,
          reason: first.reason,
          ...(first.code ? { code: first.code } : {}),
          field: first.field,
          barsAvailable,
          timeframe: resolvedTf,
          symbol: symArg ?? null,
          failures: check.failures,
          ...(first.allowed ? { allowed: first.allowed } : {}),
          ...(first.validRange ? { validRange: first.validRange } : {}),
          ...(first.futureBarsMax != null ? { futureBarsMax: first.futureBarsMax } : {}),
          ...(first.value != null ? { value: first.value } : {}),
          ...(first.hint ? { hint: first.hint } : {}),
          ...(first.example ? { example: first.example } : {}),
          warnings: [],
        }, {
          source: 'Borsam Telefon Grafik Köprüsü',
          barsAvailable,
          timeframe: resolvedTf,
          verified: false,
          phoneRenderConfirmed: false,
        });
      }
      const phoneArgs = {
        ...args,
        items: check.normalizedItems,
        ...(symArg ? { symbol: symArg } : {}),
        ...(args.timeframe || aa.timeframe ? { timeframe: resolvedTf } : {}),
      };
      const res = await phoneCall(name, phoneArgs, 18_000);
      const stAfter = await phoneStatus().catch(() => ({}));
      const aaAfter = activeAssetOf(stAfter);
      const effBars = Number.isFinite(Number(res?.barsAvailable)) ? Number(res.barsAvailable) : (barsAvailable ?? bars?.length ?? null);
      return drawEnvelope(res, {
        tool: name,
        args,
        symbol: res?.symbol ?? symArg ?? aaAfter.symbol ?? null,
        timeframe: res?.timeframe ?? resolvedTf ?? aaAfter.timeframe ?? null,
        barsAvailable: effBars,
        meta: {
          source: 'Borsam Telefon Grafik Köprüsü',
          barsAvailable: effBars,
          ...(check ? { processed: check.processed, skipped: check.skipped } : {}),
        },
      });
    }

    if (name === 'clear_drawings') {
      const res = await phoneCall('clear_drawings', args, 18_000);
      const st = await phoneStatus().catch(() => ({}));
      const aa = activeAssetOf(st);
      const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
      const effBars = Number.isFinite(Number(res?.barsAvailable)) ? Number(res.barsAvailable) : aa.barsAvailable;
      return okData({
        ok: res?.ok !== false,
        verified: true,
        phoneRenderConfirmed: true,
        symbol: res?.symbol ?? aa.symbol ?? null,
        timeframe: res?.timeframe ?? aa.timeframe ?? null,
        barsAvailable: effBars ?? null,
        drawn: 0, rendered: 0, cleared: res?.cleared ?? 0, warnings,
      }, { source: 'Borsam Telefon Grafik Köprüsü', barsAvailable: effBars ?? null }, warnings);
    }

    // ---------- v7.6: göz / görünüm / replay / indikatör / Pine ----------
    if (name === 'get_chart_state' || name === 'set_viewport' || name === 'manage_replay') {
      const res = await phoneCall(name, args, 20_000);
      if (res?.ok === false) {
        return failData(res.error || `${name} başarısız.`, {
          ...res, tool: name, ...(res.code ? { code: res.code } : {}),
        }, { source: 'Borsam Telefon Grafik Köprüsü', symbol: res?.symbol ?? null, timeframe: res?.timeframe ?? null });
      }
      return okData(res, {
        source: 'Borsam Telefon Grafik Köprüsü', symbol: res?.symbol ?? null,
        timeframe: res?.timeframe ?? null,
        barsAvailable: Number.isFinite(Number(res?.barsAvailable)) ? Number(res.barsAvailable) : null,
      });
    }
    if (name === 'manage_indicators') {
      const res = await phoneCall('manage_indicators', args, 20_000);
      if (res?.ok === false) {
        return failData(res.error || 'İndikatör işlemi reddedildi.', {
          ...res, tool: name, code: res.code ?? 'invalid_value',
          errorInfo: errorContract(res.code ?? 'invalid_value'),
        }, { source: 'Borsam Telefon Grafik Köprüsü', symbol: res?.symbol ?? null, timeframe: res?.timeframe ?? null });
      }
      return okData(res, { source: 'Borsam Telefon Grafik Köprüsü', symbol: res?.symbol ?? null, timeframe: res?.timeframe ?? null, barsAvailable: Number.isFinite(Number(res?.barsAvailable)) ? Number(res.barsAvailable) : null });
    }
    if (name === 'run_pine') {
      if (!String(args.code ?? '').trim()) {
        return failData('code gerekli.', { tool: name, code: 'invalid_value', reason: 'missing_code', errorInfo: errorContract('invalid_value') });
      }
      const res = await phoneCall('run_pine', { code: args.code, capture: args.capture !== false, seriesKeys: args.seriesKeys ?? null }, 45_000);
      if (res?.ok === false) {
        return failData(res.error || 'Pine koşumu başarısız.', {
          tool: name,
          code: res.code ?? 'pine_failed', reason: res.reason ?? 'pine_failed',
          errorInfo: errorContract(res.code ?? 'pine_failed'),
          ...(res.context ? { context: res.context } : {}),
          ...(res.scriptId ? { scriptId: res.scriptId } : {}),
          hint: 'Hata mesajını okuyup kodu düzeltin; aynı kodu aynen tekrarlamayın (döngü koruması devreye girer).',
        }, { source: 'Borsam Telefon Grafik Köprüsü', symbol: res?.symbol ?? null, timeframe: res?.timeframe ?? null });
      }
      const { capture: capImg, ...rest } = res ?? {};
      const env = okData(rest, {
        source: 'Borsam Telefon Grafik Köprüsü', symbol: res?.symbol ?? null,
        timeframe: res?.timeframe ?? null,
        barsAvailable: Number.isFinite(Number(res?.barsAvailable)) ? Number(res.barsAvailable) : null,
      });
      if (capImg && typeof capImg.base64 === 'string' && capImg.base64.length > 0) {
        return {
          content: [
            { type: 'image', data: capImg.base64, mimeType: capImg.mimeType || 'image/jpeg' },
            ...env.content,
          ],
        };
      }
      return env;
    }
    if (name === 'get_pine_output') {
      const res = await phoneCall('get_pine_output', args, 20_000);
      if (res?.ok === false) {
        return failData(res.error || 'Pine çıktısı alınamadı.', {
          ...res, tool: name, code: res.code ?? 'pine_failed',
          errorInfo: errorContract(res.code ?? 'pine_failed'),
        }, { source: 'Borsam Telefon Grafik Köprüsü', symbol: res?.symbol ?? null, timeframe: res?.timeframe ?? null });
      }
      return okData(res, { source: 'Borsam Telefon Grafik Köprüsü', symbol: res?.symbol ?? null, timeframe: res?.timeframe ?? null });
    }

    const res = await phoneCall(name, args, 18_000);
    return okData(res, { source: 'Borsam Telefon Grafik Köprüsü' });
  } catch (e) {
    if (e instanceof ProposalEnvelopeSignal) return proposalToolEnvelope(e.payload, name);
    return failEnvelope(e.message || String(e), { tool: name, ...(e?.code ? { code: e.code } : {}) });
  }
}

// ---------------------------------------------------------------------------
// v7.5.0 — Ajan sözleşmesi sarmalayıcısı.
// Sıra: plan (bütçe/dedupe/döngü) → yürüt → zarfı zenginleştir (meta.transparency,
// meta.budget, errorInfo) → deftere yaz. Böylece her yanıt "ne yaptım, kaça mal oldu,
// sayı nereden geldi" bilgisini taşır; ajan da aynı işi tekrar yapmaz.
// ---------------------------------------------------------------------------

const noReuse = (name) => NO_REUSE.has(name);

/** Sonucu değiştirmeden, daha önce üretilmiş yanıtı dedupe bilgisiyle geri verir. */
function reuseEnvelope(stored, { ageMs, reason, sessionKey, tool, limits }) {
  const res = { ...stored, content: Array.isArray(stored?.content) ? [...stored.content] : [] };
  const ti = res.content.findIndex((c) => c?.type === 'text');
  if (ti < 0) return res;
  let obj;
  try { obj = JSON.parse(res.content[ti].text); } catch { return res; }
  const note = reason === 'mutation_cooldown'
    ? `Aynı komut ${Math.round(ageMs)} ms önce çalıştırıldı; telefon tekrar meşgul edilmedi (mutation_cooldown).`
    : `Aynı çağrı ${Math.round(ageMs)} ms önce yapıldı; sonuç yeniden kullanıldı (recent_identical_call).`;
  obj.meta = {
    ...(obj.meta ?? {}),
    tool,
    sessionId: sessionKey,
    deduplicated: true,
    dedupeReason: reason,
    cacheAgeMs: Math.round(ageMs),
    budget: budgetSnapshot(sessionKey, Date.now(), limits),
    contractVersion: CONTRACT_VERSION,
  };
  obj.warnings = [...(obj.warnings ?? []), note];
  // v7.5.0: önbellekten gelen yanıt da aynı iddia denetiminden geçer (hafif denetim her yanıtta).
  const rc = claimPolicyFor(tool);
  const rdata = obj.data ?? {};
  // v7.5.1: önbellekten gelen analiz yanıtı ATIF BLOĞUNU kaybetmez.
  obj.meta.claim = {
    ...rc,
    ...(obj.meta.claim?.citation ? { citation: obj.meta.claim.citation } : {}),
    ...(obj.meta.claim?.uncited ? { uncited: true } : {}),
    scope: { symbol: rdata.symbol ?? rdata.id ?? null, timeframe: rdata.timeframe ?? null },
  };
  // Aynı çizim önbellekten geldiyse "yeniden çizildi" değildir.
  if (rc.kind === 'render_record') {
    // Önbellekten gelen çizim: sayılar korunur ama "yeni çizim" OLMADIĞI açıkça yazılır.
    obj.render = {
      ...(obj.render ?? {}),
      status: 'cached',
      means: 'önceki çizim yeniden kullanıldı; yeni bir çizim yapılmadı',
    };
    obj.meta.newDraw = false;
    if (obj.evidence) obj.evidence.means = obj.render.means;
    obj.meta.evidence = obj.evidence ?? obj.meta.evidence;
  }
  obj.meta.trustProtocol = TRUST_PROTOCOL.version;
  if (rc.kind === 'frame_record' || rc.kind === 'render_record') {
    obj.evidence = obj.meta.evidence ?? {
      kind: rc.kind,
      authority: 'presentation_only',
      means: rc.kind === 'frame_record' ? 'kare kaydı alındı' : 'nesneler ekrana çizildi',
      notMeans: rc.cannotSay,
      scope: { symbol: rdata.symbol ?? null, timeframe: rdata.timeframe ?? null, isolated: true },
    };
    if (rc.kind === 'frame_record') {
      // Aynı kare önbellekten geldiyse yeni kanıt değildir (S3).
      obj.evidence = { ...obj.evidence, redundant: true, newEvidence: false };
      obj.warnings = [...obj.warnings, 'redundant_frame'];
      obj.meta.note = 'Aynı kare önbellekten geldi: yeni kanıt yok (redundant_frame).';
    }
    obj.meta.evidence = obj.evidence; // meta ve üst düzey kanıt bloğu aynı şeyi söylemeli
  }
  obj.data = obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
    ? { ...obj.data, meta: { ...(obj.data.meta ?? {}), deduplicated: true, cacheAgeMs: Math.round(ageMs) } }
    : obj.data;
  res.content[ti] = { type: 'text', text: JSON.stringify(obj) };
  res.structuredContent = obj;
  return res;
}

/** Zarfı ajan sözleşmesi alanlarıyla zenginleştirir ve deftere yazar. */
function finalizeToolResult(raw, { name, sessionKey, args, startedAt, cost, limits }) {
  if (raw?.proposalAsync || raw?.proposalStatus) {
    // Approval pending/terminal zarfı asla normal render sonucu, dedupe veya rememberResult değildir.
    const ti = Array.isArray(raw?.content) ? raw.content.findIndex((c) => c?.type === 'text') : -1;
    let obj = null;
    if (ti >= 0) { try { obj = JSON.parse(raw.content[ti].text); } catch { obj = null; } }
    if (obj) {
      obj.meta = {
        ...(obj.meta ?? {}), tool: name, sessionId: sessionKey,
        requestId: `r${Date.now().toString(36)}`, tookMs: Math.max(0, Date.now() - startedAt),
        contractVersion: CONTRACT_VERSION, approvalRequired: obj.status === 'approval_required' || obj.status === 'awaiting_approval',
        proposalStatus: raw.proposalStatus === true, newDraw: false, deduplicated: false, dedupeReason: null,
      };
      raw.content[ti] = { type: 'text', text: JSON.stringify(obj) };
      raw.structuredContent = obj;
    }
    return raw;
  }
  const endedAt = Date.now();
  const ti = Array.isArray(raw?.content) ? raw.content.findIndex((c) => c?.type === 'text') : -1;
  let obj = null;
  if (ti >= 0) { try { obj = JSON.parse(raw.content[ti].text); } catch { obj = null; } }
  if (!obj || typeof obj !== 'object') {
    recordToolCall({ sessionKey, tool: name, args, startedAt, endedAt, ok: raw?.isError !== true, cost });
    return raw;
  }
  const ok = raw?.isError !== true && obj.ok !== false;
  const data = obj.data ?? {};
  const claim = claimPolicyFor(name);
  // v7.5.0 güven kalibrasyonu: her yanıt "ne söyleyebilir / ne söyleyemez" bilgisini taşır.
  // v7.5.1: get_quote/get_candles gibi bazı araçlar 'id' döndürür; atıf boş kalmasın.
  const symbolOf = data.symbol ?? data.id ?? obj.meta?.symbol ?? args?.symbol ?? null;
  const tfOf = data.timeframe ?? obj.meta?.timeframe ?? args?.timeframe ?? null;
  const frameHash = data.frameHash ?? obj.meta?.frameHash ?? null;
  if (claim.kind === 'render_record' || claim.kind === 'frame_record') {
    const redundant = claim.kind === 'frame_record' && frameHash
      ? frameSeen({ sessionKey, frameHash, symbol: symbolOf, timeframe: tfOf })
      : false;
    // v7.5.1 (P0): "çizildi" sözü ÖLÇÜLEN nesne sayısına bağlanır.
    // drawn = istenen/oluşturulan, rendered = tuvalde görünen, verified = hepsi göründü mü.
    // Hata zarfında (failEnvelope) alanlar üst düzeyde durur; iki yeri birlikte oku.
    const drawnN = Number(data.drawn ?? data.drawnNow ?? data.requested ?? obj.drawn ?? obj.drawnNow ?? 0);
    const renderedN = Number(data.rendered ?? data.painted ?? obj.rendered ?? obj.painted ?? 0);
    const verifiedFlag = data.verified === true || obj.verified === true;
    // Çizim metası olmayan hata (ör. invalid_enum) "boş çizim" değildir; ayrı raporlanır.
    const hasRenderData = ['rendered', 'drawn', 'drawnNow'].some((k) => (data && k in data) || (obj && k in obj));
    const renderStatus = !hasRenderData ? 'failed'
      : renderedN <= 0 ? 'empty'
        : (drawnN > 0 && renderedN < drawnN) ? 'partial'
          : verifiedFlag ? 'complete' : 'rendered';
    const renderTfScope = claim.kind === 'render_record'
      ? tfScopeOf({
        sessionKey, symbol: symbolOf, timeframe: tfOf,
        extra: { calls: 1, verified: verifiedFlag, rendered: renderedN },
      })
      : null;
    obj.render = {
      status: renderStatus,
      drawn: Number.isFinite(drawnN) ? drawnN : null,
      rendered: Number.isFinite(renderedN) ? renderedN : null,
      failed: Number.isFinite(drawnN) && Number.isFinite(renderedN) ? Math.max(0, drawnN - renderedN) : null,
      verifiedAll: verifiedFlag,
      means: {
        complete: drawnN > 0 ? `nesnelerin tamamı (${renderedN}/${drawnN}) ekrana çizildi` : 'nesneler ekrana çizildi',
        rendered: 'nesneler ekrana çizildi; tek tek görünürlük doğrulanmadı',
        partial: 'nesnelerin bir kısmı ekrana çizildi',
        empty: 'hiçbir nesne ekrana çizilemedi',
        failed: 'çizim komutu başarısız oldu',
      }[renderStatus],
    };
    obj.evidence = {
      kind: claim.kind,
      authority: 'presentation_only',
      means: claim.kind === 'frame_record' ? 'kare kaydı alındı' : obj.render.means,
      notMeans: claim.cannotSay,
      // S6: kayıt yalnız bu sembol + zaman dilimi için geçerli.
      scope: { symbol: symbolOf, timeframe: tfOf, isolated: true },
      ...(claim.kind === 'render_record'
        ? { render: obj.render, tfScope: renderTfScope }
        : {}),
      ...(frameHash ? { frameHash } : {}),
      ...(claim.kind === 'frame_record' ? { redundant, newEvidence: !redundant } : {}),
    };
    if (claim.kind === 'render_record') {
      // Taze yanıt: bu çağrı gerçekten yeni bir çizim mi? (önbellek yolu newDraw:false yazar)
      obj.meta = { ...(obj.meta ?? {}), newDraw: true };
    }
    if (claim.kind === 'render_record' && renderStatus !== 'complete') {
      const code = { empty: 'render_empty', partial: 'render_partial', rendered: 'render_unverified', failed: 'render_failed' }[renderStatus];
      obj.warnings = [...(Array.isArray(obj.warnings) ? obj.warnings : []), code];
      obj.meta = { ...(obj.meta ?? {}) };
      obj.meta.note = renderStatus === 'empty'
        ? `Hiçbir nesne ekrana çizilemedi (0/${drawnN || '?'} görünür). "Çizildi" DEME; kullanıcıya çizilemediğini söyle (S2).`
        : renderStatus === 'partial'
          ? `Kısmi başarı: nesnelerin yalnız ${renderedN}/${drawnN} kadarı ekranda göründü; "tamamı çizildi" DEME (S2).`
          : renderStatus === 'rendered'
            ? `Nesneler ekrana çizildi (${renderedN} nesne) ama tek tek görünürlük doğrulanmadı; "doğrulandı" DEME (S2).`
            : 'Çizim komutu başarısız oldu; "çizildi" DEME.';
    }
    if (redundant) {
      obj.warnings = [...(Array.isArray(obj.warnings) ? obj.warnings : []), 'redundant_frame'];
      obj.meta.note = 'Aynı kare daha önce alındı: yeni kanıt yok (redundant:true). Kareyi "yeniden onay" sayma (S3).';
    }
    // Çizim, aynı sembol+zaman dilimi için oturumda analiz yapılmadan yapıldıysa yönlendir (bloklamaz).
    // Danışma uyarısı: yalnız bu TF'deki İLK çizimde. Defter isolate'te tutulduğu için
    // her çağrıda tekrarlamak yanıltıcı olurdu (v7.5.1).
    const firstDrawInScope = (renderTfScope?.calls ?? 0) <= 1;
    if (claim.kind === 'render_record' && ok && firstDrawInScope
      && symbolOf && tfOf && !analysisSeen({ sessionKey, symbol: symbolOf, timeframe: tfOf })) {
      obj.warnings = [...(Array.isArray(obj.warnings) ? obj.warnings : []), 'analysis_before_draw'];
      obj.meta = { ...(obj.meta ?? {}) };
      obj.meta.advisory = [...(obj.meta.advisory ?? []), {
        code: 'analysis_before_draw',
        blocking: false,
        note: 'Bu zaman diliminde analiz çağrısı bu oturumda görülmedi; seviyelerin kaynağını analiz aracından doğrulayın (S1).',
      }];
      obj.suggestedNext = {
        tool: 'get_support_resistance',
        args: { symbol: symbolOf, timeframe: tfOf },
        why: 'Çizilen seviyelerin kaynağı analiz aracı olmalı; çizim iddia taşımaz (S1/S2).',
      };
    }
  }
  // v7.5.0/v7.5.1 (S1): sayı taşıyan her yanıt kaynağıyla anılır — sembol + zaman dilimi + asOf.
  // v7.9.1 denetimi (W3): 'dataset' (tarama) ve 'series' (Pine çıktı) sınıfları da
  // atıf taşır; taramanın tek sembolü olmadığı için atıf universe + timeframe + scannedAt'tır.
  if (claim.kind === 'analysis' || claim.kind === 'dataset' || claim.kind === 'series' || NUMERIC_KINDS.has(claim.kind)) {
    const asOf = data.asOf ?? data.meta?.asOf ?? obj.meta?.asOf ?? data.closedAsOf ?? null;
    const scannedAt = data.scannedAt ?? obj.scannedAt ?? obj.meta?.scannedAt ?? null;
    const universeOf = data.universe ?? obj.universe ?? args?.universe ?? null;
    const notApplicable = [];
    // Fiyat anlık görüntüdür: zaman dilimi yokluğu eksiklik değil, "uygulanamaz"dır.
    if (!tfOf) notApplicable.push('timeframe');
    if (!symbolOf) notApplicable.push('symbol');
    const citation = {
      symbol: symbolOf, timeframe: tfOf, asOf,
      // Öncelik üst düzey alanda: seri meta'sı genel konvansiyonu taşır, araç kendi konvansiyonunu söyler.
      asOfConvention: data.asOfConvention ?? obj.asOfConvention ?? obj.meta?.asOfConvention ?? null,
      asOfSource: data.asOfSource ?? obj.asOfSource ?? null,
      ...(notApplicable.length ? { notApplicable } : {}),
    };
    if (claim.kind === 'dataset') {
      citation.universe = universeOf;
      citation.scannedAt = scannedAt;
      // Her satır kendi kapanış anını taşır; taramanın geneli scannedAt ile anılır.
      citation.rowAsOf = claim.rowCitation ?? 'asOf';
    }
    const required = claim.kind === 'dataset'
      ? [['universe', universeOf], ['timeframe', tfOf], ['scannedAt', scannedAt]]
      : claim.kind === 'series'
        ? [['symbol', symbolOf], ['timeframe', tfOf]]
        : [['symbol', symbolOf], ['asOf', asOf]];
    const missingFields = required.filter(([, value]) => value == null || value === '').map(([key]) => key);
    obj.meta.claim = {
      ...claim,
      citation,
      ...(missingFields.length ? { uncited: true, uncitedFields: missingFields } : {}),
    };
    // Davranış değişikliği olmaması için uyarı yalnız eski sınıflarda üretilir;
    // dataset/series eksikliğini meta.claim.uncitedFields ile söyler.
    if (ok && missingFields.length && (claim.kind === 'analysis' || NUMERIC_KINDS.has(claim.kind))) {
      obj.warnings = [...(Array.isArray(obj.warnings) ? obj.warnings : []), 'missing_asof'];
    }
  }
  obj.meta = {
    ...(obj.meta ?? {}),
    tool: name,
    sessionId: sessionKey,
    requestId: `r${endedAt.toString(36)}`,
    tookMs: Math.max(0, endedAt - startedAt),
    contractVersion: CONTRACT_VERSION,
    budget: budgetSnapshot(sessionKey, endedAt, limits),
    transparency: transparencyOf({ payload: obj, tool: name }),
    deduplicated: Boolean(obj.meta?.deduplicated),
    dedupeReason: obj.meta?.dedupeReason ?? null,
    guardrails: { deduplicated: false, loopDetected: false },
    // Hafif denetim (tüm araçlar): bu yanıt hangi iddiayı taşıyabilir?
    claim: obj.meta?.claim ?? { ...claim, scope: { symbol: symbolOf, timeframe: tfOf } },
    trustProtocol: TRUST_PROTOCOL.version,
    ...(obj.evidence ? { evidence: obj.evidence } : {}),
  };
  if (!ok) {
    const rawCode = obj.code ?? obj.errorInfo?.code ?? obj.reason ?? 'internal_error';
    const code = typeof rawCode === 'string' ? rawCode : 'internal_error';
    obj.errorInfo = errorContract(code, typeof obj.errorInfo === 'object' && obj.errorInfo ? obj.errorInfo : {});
    if (obj.errorInfo.stopRepeat) obj.stopRepeat = true;
  }
  raw.content[ti] = { type: 'text', text: JSON.stringify(obj) };
  raw.structuredContent = obj;
  if (ok) rememberResult({ sessionKey, tool: name, args, result: raw, at: endedAt });
  recordToolCall({
    sessionKey, tool: name, args, startedAt, endedAt, ok,
    code: obj.errorInfo?.code ?? null,
    verified: typeof data.verified === 'boolean' ? data.verified : null,
    rendered: Number.isFinite(Number(data.rendered)) ? Number(data.rendered) : null,
    symbol: symbolOf,
    timeframe: tfOf,
    frameHash,
    cost,
  });
  return raw;
}

/**
 * Tüm araç çağrılarının tek giriş noktası: guardrail planı, yürütme, zarf zenginleştirme.
 * `ctx.sessionId` (index.js tarafından Mcp-Session-Id/token'dan üretilir) oturum defterini izole eder.
 */
const CTX_SESSION_IDS = new WeakMap();
let ctxSessionSeq = 0;
/** ctx.sessionId yoksa aynı istek bağlamı için sabit, farklı bağlamlar için benzersiz anahtar. */
function sessionKeyOf(ctx) {
  if (ctx?.sessionId) return String(ctx.sessionId);
  if (!ctx || typeof ctx !== 'object') return 'local';
  let id = CTX_SESSION_IDS.get(ctx);
  if (!id) { ctxSessionSeq += 1; id = `ctx-${ctxSessionSeq}`; CTX_SESSION_IDS.set(ctx, id); }
  return id;
}

export async function runTool(name, args = {}, ctx = {}) {
  const sessionKey = sessionKeyOf(ctx);
  const limits = { ...AGENT_LIMITS, ...(ctx.limits ?? {}) };
  const spec = MCP_TOOLS.find((t) => t.name === name);
  if (!spec) {
    return failEnvelope(`Bilinmeyen araç: ${name}`, {
      tool: name, code: 'unknown_tool', errorInfo: errorContract('unknown_tool'),
      hint: 'get_agent_contract ile araç listesini okuyun.',
    });
  }
  // Telefon grubundaki salt okunur status araçları mutation cooldown'unun
  // öznesi değildir; gerçek mutating bayrağı tool sözleşmesinden gelir.
  const mutating = Boolean(spec.mutating);
  const cost = toolCost(name);
  const startedAt = Date.now();
  // Çizim komutları daha uzun süre bastırılır (aynı çizim 20 sn içinde yeniden çizilmesin).
  const cooldownMs = DRAW_TOOLS.has(name) ? limits.drawCooldownMs : null;
  const plan = planToolCall({
    sessionKey, tool: name, args, mutating, cost,
    // Pending proposal zarfı özel finalize dalında rememberResult'a girmez;
    // daha önce onaylanmış normal sonuçların mevcut dedupe davranışı korunur.
    reusable: !noReuse(name), cooldownMs, now: startedAt, limits,
  });

  if (plan.action === 'loop') {
    return failEnvelope('Ajan döngüsü tespit edildi: aynı hatalı çağrı üst üste tekrarlandı.', {
      tool: name, code: 'agent_loop_detected', reason: 'agent_loop_detected',
      attempts: plan.attempts, stopRepeat: true,
      errorInfo: errorContract('agent_loop_detected', { attempts: plan.attempts, retryAfterMs: plan.retryAfterMs }),
      hint: 'Argümanı değiştirin; değiştiremiyorsanız get_session_digest ile durumu raporlayıp durun.',
    }, {
      tool: name, sessionId: sessionKey, guardrails: { loopDetected: true },
      claim: { ...claimPolicyFor(name), scope: { symbol: args.symbol ?? null, timeframe: args.timeframe ?? null } },
      trustProtocol: TRUST_PROTOCOL.version,
      budget: budgetSnapshot(sessionKey, Date.now(), limits),
    });
  }
  if (plan.action === 'budget') {
    return failEnvelope(`Dakikalık ${plan.bucket} bütçesi aşıldı (${plan.used}/${plan.limit} birim).`, {
      tool: name, code: 'budget_exceeded', reason: 'budget_exceeded',
      bucket: plan.bucket, used: plan.used, limit: plan.limit,
      errorInfo: errorContract('budget_exceeded', { retryAfterMs: plan.retryAfterMs }),
    }, {
      tool: name, sessionId: sessionKey, budget: budgetSnapshot(sessionKey, Date.now(), limits), retryAfterMs: plan.retryAfterMs,
      claim: { ...claimPolicyFor(name), scope: { symbol: args.symbol ?? null, timeframe: args.timeframe ?? null } },
      trustProtocol: TRUST_PROTOCOL.version,
    });
  }
  if (plan.action === 'reuse') {
    return reuseEnvelope(plan.result, {
      ageMs: plan.ageMs, reason: plan.reason, sessionKey, tool: name, limits,
    });
  }

  let raw;
  try {
    raw = await executeToolRaw(name, args, ctx);
  } catch (e) {
    raw = failEnvelope(e?.message ?? String(e), {
      tool: name, code: 'internal_error', errorInfo: errorContract('internal_error'),
    });
  }
  if (!raw?.proposalAsync && !raw?.proposalStatus) {
    const proposal = proposalPayloadOf(raw);
    if (proposal && isProposalStatusPayload(raw)) raw = proposalToolEnvelope(proposal, name);
  }
  return finalizeToolResult(raw, { name, sessionKey, args, startedAt, cost, limits });
}

const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DEFAULT_PROTOCOL = '2025-03-26';

export async function handleMcpJsonRpc(body, ctx) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Geçersiz JSON-RPC 2.0 isteği.' } };
  }
  const { jsonrpc = '2.0', id, method, params = {} } = body;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

  if (jsonrpc !== '2.0' || typeof method !== 'string' || !method) return fail(-32600, 'Geçersiz JSON-RPC 2.0 isteği.');
  // JSON-RPC 2.0: id'siz istekler veya notifications/* bildirimleri yanıt üretmez (202 Accepted).
  if (id === undefined || id === null || method.startsWith('notifications/')) return null;

  if (method === 'initialize') {
    const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
    const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : DEFAULT_PROTOCOL;
    return ok({
      protocolVersion,
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        prompts: { listChanged: false },
      },
      serverInfo: {
        name: 'borsam-mcp',
        version: WORKER_VERSION,
        workerVersion: WORKER_VERSION,
        appVersion: APP_VERSION,
        build: APP_BUILD,
        schemaVersion: SCHEMA_VERSION,
      },
      instructions: `Borsam v${WORKER_VERSION} Hibrit MCP (uygulama v${APP_VERSION}, derleme ${APP_BUILD}, şema ${SCHEMA_VERSION}). Oturum başında BİR kez get_agent_contract (veya borsam://contract) çağırın: araç maliyetleri, dakikalık bütçe, tekrar bastırma ve döngü koruması orada tanımlıdır. Bulut araçları (analiz, tarama, fiyat) 7/24 çalışır; çizim/ekran görüntüsü araçları telefon ön planda / split screen açıkken çalışır ve önce get_phone_status ister. Her yanıt meta.transparency (sayının kaynağı, gecikme, tavsiye verilmedi) ve meta.budget (kalan bütçe) taşır. Aynı araç+girdi kısa sürede tekrarlanırsa meta.deduplicated:true döner; aynı hatalı çağrı üç kez tekrarlanırsa agent_loop_detected + stopRepeat:true gelir. Sayı uydurmayın, yatırım tavsiyesi vermeyin; iş bitince get_session_digest ile ne yaptığınızı özetleyin. HTTP 1010 alırsanız açık bir User-Agent (ör. curl/8.5.0) ekleyin; workers.dev üzerinde WAF muafiyeti işe yaramaz; telefon köprüsü için custom domain/route kullanın.`,
    });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') {
    // v7.5.0: title + annotations + outputSchema (MCP 2025-06-18) ile birlikte.
    return ok({ tools: MCP_TOOLS_PUBLIC });
  }
  if (method === 'tools/call') {
    if (!params || typeof params !== 'object' || typeof params.name !== 'string' || !params.name) {
      return fail(-32602, 'Geçersiz parametre: tools/call için string "name" gerekir.');
    }
    if (params.arguments !== undefined && (typeof params.arguments !== 'object' || params.arguments === null || Array.isArray(params.arguments))) {
      return fail(-32602, 'Geçersiz parametre: "arguments" bir nesne olmalıdır.');
    }
    const res = await runTool(params.name, params.arguments ?? {}, ctx);
    return ok(res);
  }
  if (method === 'resources/list') return ok({ resources: MCP_RESOURCES });
  if (method === 'resources/read') {
    const uri = String(params?.uri ?? '');
    // Resource içinde bir aracı doğrudan çalıştırmak guard'ları atlar. Araç
    // kaynakları da runTool zarfını ve aynı bütçe/dedupe/döngü planını kullanır.
    const readToolResource = async (name, args) => {
      const result = await runTool(name, args, ctx);
      const textItem = result?.content?.find((item) => item?.type === 'text');
      let payload;
      try { payload = result?.structuredContent ?? JSON.parse(textItem?.text || '{}'); } catch {
        return fail(-32603, `Araç resource yanıtı okunamadı: ${name}`);
      }
      return ok({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(payload ?? {}, null, 2) }] });
    };
    if (uri === 'borsam://guide') {
      return ok({ contents: [{ uri, mimeType: 'text/markdown', text: buildLlmsFull(ctx.origin ?? '') }] });
    }
    if (uri === 'borsam://status') {
      return ok({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ ...versionInfo(), bist: bistStatus(), phone: await ctx.phoneStatus() }, null, 2) }] });
    }
    if (uri === 'borsam://bist30') {
      return readToolResource('scan_bist', { universe: 'bist30', preset: 'all', limit: 30 });
    }
    if (uri === 'borsam://contract') {
      return ok({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(agentContract({ tools: MCP_TOOLS, origin: ctx.origin ?? null }), null, 2) }] });
    }
    if (uri === 'borsam://watchlist') {
      // Mevcut JSON-RPC yetkilendirme hatası korunur; tam token sonrası
      // Relay çağrısı da get_watchlist aracının ortak guard'ından geçer.
      if (ctx.role && ctx.role !== 'full') return fail(-32003, 'Telefon takip listesi için tam yetkili MCP_TOKEN gerekir.');
      return readToolResource('get_watchlist', {});
    }
    return fail(-32002, `Resource bulunamadı: ${uri}`);
  }
  if (method === 'prompts/list') return ok({ prompts: MCP_PROMPTS });
  if (method === 'prompts/get') {
    const nm = String(params?.name ?? '');
    const pa = params?.arguments ?? {};
    if (nm === 'tam_teknik_inceleme') {
      const sym = promptSymbol(pa.symbol);
      if (!sym) {
        return fail(-32602, 'Geçersiz "symbol": prompt yalnız varlık kataloğundaki kısa bir sembol kodu alır (ör. THYAO, BIST:GARAN, USDTRY). Serbest metin, uzun girdi veya talimat içeren değer kabul edilmez.');
      }
      return ok({
        description: `${sym} için kapsamlı inceleme + canlı grafik çizimi`,
        messages: [{ role: 'user', content: { type: 'text', text: `${sym} için önce get_full_analysis çağır. Sonra get_phone_status ile telefon ön plandaysa open_asset("${sym}") ve draw_layer("destek"), draw_layer("yapi") çizip capture_chart_image ile grafiği doğrula ve Türkçe özet çıkar.` } }],
      });
    }
    if (nm === 'bist_firsat_taramasi') {
      const u = pa.universe === 'bist50' ? 'bist50' : 'bist30';
      return ok({
        description: `${u.toUpperCase()} fırsat taraması`,
        messages: [{ role: 'user', content: { type: 'text', text: `scan_bist(universe="${u}", preset="all") çağır; RSI, hacim oranı, EMA20>EMA50 ve skor metrikleriyle en güçlü 5 adayı gerekçe, destek/direnç ve risk notuyla sırala. Yatırım tavsiyesi olmadığını belirt.` } }],
      });
    }
    return fail(-32602, `Prompt bulunamadı: ${nm}`);
  }

  return fail(-32601, `Desteklenmeyen metot: ${method}`);
}
