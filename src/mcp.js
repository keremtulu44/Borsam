// Borsam v7 MCP Streamable HTTP (JSON-RPC 2.0) motoru.
// 23 araç (Bulut: piyasa + teknik analiz + BIST tarayıcı, Telefon: çizim + ekran görüntüsü + takip/alarm)
// + 4 Resource + 2 Prompt.
import {
  getBars, getQuote, searchAssets, scanBist, ANALYSIS_LIMIT, normTf, resolveTf,
  closedBars, seriesMeta, barCloseAt, barCloseEstimate, spanFromTf,
  validateScanRequest, SCAN_PRESETS, PRESET_CONFIG, SCAN_FILTER_BOUNDS,
} from './market.js';
import {
  facts, supportResistance, zoneSet, trendLines, channel, fibonacci,
  structure, patterns, fairValueGaps, orderBlocks, round, cleanTail, isSyntheticBar, tradePlan,
} from './lib/analysis.js';
import { scorecard } from './lib/scorecard.js';
import { bistStatus, computeFreshness } from './lib/market-status.js';
import { buildLlmsFull } from './guide.js';
import { okEnvelope, failEnvelope } from './lib/envelope.js';
import { APP_VERSION, WORKER_VERSION, APP_BUILD, SCHEMA_VERSION, MIN_COMPAT_APP_VERSION, CHANGELOG, versionInfo } from './lib/version.js';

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
    description: 'Belirli zaman dilimi için OHLCV mum verilerini döndürür.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string', enum: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'], default: 'D' },
        limit: { type: 'integer', minimum: 30, maximum: 500, default: 220 },
      },
      required: ['symbol'],
    },
  },

  // ---------- Teknik Analiz (Bulut 7/24) ----------
  {
    name: 'get_full_analysis',
    description: 'Tek çağrıda kapsamlı teknik analiz: skor kartı, RSI/EMA/MACD/Bollinger, destek/direnç, piyasa yapısı (YT/YD/AT/AD), trend çizgisi, kanal, Fibonacci, FVG, order block ve formasyonlar.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        timeframe: { type: 'string', default: 'D' },
      },
      required: ['symbol'],
    },
  },
  {
    name: 'get_scorecard',
    description: '0–100 teknik skor kartını (trend, momentum, konum, hacim kırılımıyla) döndürür.',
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
        preset: { type: 'string', enum: ['all', 'gainers', 'losers', 'volume', 'score', 'oversold', 'overbought', 'ema', 'squeeze', 'breakout'], default: 'all' },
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
    description: 'Telefondaki aktif grafikte canlı çizim katmanı çizer ve aynı karede piksel/nesne doğrulaması yapar. Katmanlar: destek, trend, kanal, fibonacci, yapi, formasyon, bosluk, orderblock, likidite, plan; veya "clean". "destek" bulut get_full_analysis.supportResistance ile birebir aynı bölge kümesini kullanır ve data.zones=[{side,low,high,touches,zoneId}] döner. phoneRenderConfirmed yalnızca verified:true iken true olur.',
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
    description: 'Telefondaki grafikte özel zone/line/level/arrow/note/path/channel/fib/scenario çizer (mum üstü zIndex:10000 + ekran koordinatlı vektörel tuval + aynı kare piksel doğrulaması). Aktif zaman dilimindeki barsAvailable döner. channel için from/to/through (veya 3 elemanlı points) zorunludur; eksikse error:"needs_from_to_through", hint ve example döner. phoneRenderConfirmed yalnızca verified:true iken true olur.',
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
    description: 'Telefondaki grafikte Borsam katmanlarının çizdiği nesneleri id + katman olarak listeler (silinebilir id kaynağı).',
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
    description: 'Telefondaki aktif grafiğin güncel ekran görüntüsünü (JPEG base64, <4 MiB) MCP image content olarak döndürür. ageMs ve piyasa durumuna duyarlı stale kontrolü içerir.',
    group: 'phone',
    mutating: false,
    inputSchema: { type: 'object', properties: {} },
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
];

const MCP_RESOURCES = [
  { uri: 'borsam://guide', name: 'Borsam MCP Kullanım Kılavuzu', mimeType: 'text/markdown', description: 'Tüm araçlar, iş akışları ve örnekler' },
  { uri: 'borsam://status', name: 'Sistem, Sürüm ve BIST Seans Durumu', mimeType: 'application/json', description: 'Sürüm, BIST seansı + bağlı telefon durumu' },
  { uri: 'borsam://bist30', name: 'BIST 30 Canlı Tarama Özeti', mimeType: 'application/json', description: 'Anlık BIST 30 skor/RSI/hacim taraması' },
  { uri: 'borsam://watchlist', name: 'Telefon Takip Listesi', mimeType: 'application/json', description: 'Cihazdaki aktif takip listesi' },
];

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
const analysisBars = (bars, tf) => closedBars(bars, tf);
const analysisMeta = (bars, { tf = 'D', clean, scorecard: sc, isBist = true, rawBars = null, extra = {} } = {}) => {
  const c = clean ?? cleanTail(analysisBars(bars, tf));
  return seriesMeta(rawBars ?? bars, {
    tf, clean: c, scorecard: sc, isBist, seriesLimit: ANALYSIS_LIMIT,
    extra: {
      syntheticBarsExcluded: (rawBars ?? bars).filter(isSyntheticBar).length,
      barsAvailable: c.bars.length,
      ...extra,
    },
  });
};
export const ALLOWED_TIMEFRAMES = ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'];

/** Zaman dilimi alan araçlar (BOR-01 kabul kriteri). */
const TF_TOOLS = new Set([
  'get_candles', 'get_full_analysis', 'get_scorecard', 'get_support_resistance', 'get_structure',
  'get_fvg', 'get_order_blocks', 'get_patterns', 'get_fibonacci', 'get_trendlines',
  'open_asset', 'draw_layer', 'draw_custom_sketch', 'scan_bist',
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

const SKETCH_KINDS = new Set(['zone', 'line', 'level', 'arrow', 'note', 'path', 'channel', 'fib', 'scenario']);
const KIND_ALIAS = { box: 'zone', rect: 'zone', trend: 'line', hline: 'level', hray: 'level', polyline: 'path', fibonacci: 'fib' };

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
    if (resolved < 0 || resolved >= n) {
      failures.push({
        index, kind, field, reason: 'out_of_range', code: 'bar_out_of_range',
        value: num, barsAvailable: n, resolvedIndex: Math.round(resolved), timeframe: tf,
        validRange: offset != null ? [0, Math.max(0, n - 1 + offset)] : [0, Math.max(0, n - 1)],
        hint: offset != null ? 'barsBack/barsForward verildiği için bar son bardan göreli sayılır.' : `bar 0..${Math.max(0, n - 1)} aralığında olmalı (telefon ${n} bar tutuyor).`,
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
      ? 'Tüm nesneler tek karede doğrulandı (verified:true).'
      : (noPattern
        ? 'Bu zaman diliminde çizilecek desen bulunamadı (no_pattern).'
        : `Kısmi başarı: ${common.rendered ?? 0} nesne çizildi, bazı öğeler görünür alan dışında kaldı (failures[] ve objects[] içinde).`),
  };
  return okData(payload, finalMeta, warnings);
};

export async function runTool(name, args = {}, ctx = {}) {
  const { phoneCall, phoneStatus, role = 'full', fetchFn = null } = ctx;
  const spec = MCP_TOOLS.find((t) => t.name === name);
  if (!spec) return failEnvelope(`Bilinmeyen araç: ${name}`, { tool: name });
  // Telefon köprüsü (okuma dahil: ekran görüntüsü/takip listesi) yalnızca tam yetkili MCP_TOKEN ile açılır.
  if (role !== 'full' && (spec.group === 'phone' || spec.mutating)) {
    return failEnvelope(`Bu araç (${name}) tam yetkili MCP_TOKEN ister. READONLY_TOKEN ile çağrılamaz.`, { tool: name });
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
  const analyzeFor = async (symbol, timeframe) => {
    const { asset, tf, bars } = await getBars(symbol, timeframe, ANALYSIS_LIMIT, mOpts);
    const clean = cleanTail(analysisBars(bars, tf));
    return { asset, tf, bars: clean.bars, clean, rawBars: bars };
  };
  const warnSynthetic = (clean) => clean.syntheticBarsExcluded
    ? [`${clean.syntheticBarsExcluded} adet sıfır hacimli yer tutucu bar göstergelerden çıkarıldı.`] : [];

  try {
    if (name === 'search_assets') {
      return okData({ results: searchAssets(args.query, args.limit) }, { source: 'Borsam varlık kataloğu', delayed: false });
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
      const { asset, tf, bars } = await getBars(args.symbol, args.timeframe, args.limit, mOpts);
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
    const analyze = () => analyzeFor(args.symbol, args.timeframe);
    if (name === 'get_scorecard') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const sc = scorecard(bars);
      return okData(
        { symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, scorecard: sc, meta: analysisMeta(clean.bars, { tf, clean, rawBars, scorecard: sc, isBist: asset.market === 'BIST' }) },
        {}, warnSynthetic(clean),
      );
    }
    if (name === 'get_support_resistance') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const z = zoneSet(bars, { tf });
      return okData({
        symbol: asset.id, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length,
        zones: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches, zoneId: x.zoneId })),
        zonesFrom: z.zonesFrom, barsUsed: z.barsUsed, asOf: z.asOf,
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
      const z = zoneSet(bars, { tf });
      return okData({
        symbol: asset.id, name: asset.name, timeframe: tf, timeframeRequested: tfRequested, barsAvailable: bars.length, bist: bistStatus(),
        facts: facts(bars, { asOfMs: bars.length ? barCloseEstimate(bars.at(-1).time, tf, asset.market === 'BIST') : undefined }), scorecard: sc,
        zones: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches, zoneId: x.zoneId })),
        supportResistance: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches, zoneId: x.zoneId })),
        zonesFrom: z.zonesFrom, barsUsed: z.barsUsed,
        structure: structure(bars),
        fvg: fvg.map((x) => ({ up: x.up, low: round(x.low), high: round(x.high) })),
        fvgMeta: { limit: 4, returned: fvg.length },
        orderBlocks: orderBlocks(bars, { perSide: 2 }).map((x) => ({ up: x.up, low: round(x.low), high: round(x.high) })),
        patterns: patterns(bars), fibonacci: fibonacci(bars),
        disclaimer: 'Veriler gecikmelidir; yatırım tavsiyesi değildir.',
        meta: analysisMeta(bars, { tf, clean, rawBars, scorecard: sc, isBist: asset.market === 'BIST' }),
      }, {}, warnSynthetic(clean));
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
          delayed: true,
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

    const res = await phoneCall(name, args, 18_000);
    return okData(res, { source: 'Borsam Telefon Grafik Köprüsü' });
  } catch (e) {
    return failEnvelope(e.message || String(e), { tool: name });
  }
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
      instructions: `Borsam v${WORKER_VERSION} Hibrit MCP (uygulama v${APP_VERSION}, derleme ${APP_BUILD}, şema ${SCHEMA_VERSION}). Önce GET /guide veya resource borsam://guide okuyun. Bulut araçları (analiz, tarama, fiyat) 7/24 çalışır; çizim/ekran görüntüsü araçları telefon ön planda / split screen açıkken çalışır. HTTP 1010 alırsanız açık bir User-Agent (ör. curl/8.5.0) ekleyin. phoneRenderConfirmed yalnızca verified:true iken true olur.`,
    });
  }
  if (method === 'ping') return ok({});
  if (method === 'tools/list') {
    return ok({ tools: MCP_TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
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
    if (uri === 'borsam://guide') {
      return ok({ contents: [{ uri, mimeType: 'text/markdown', text: buildLlmsFull(ctx.origin ?? '') }] });
    }
    if (uri === 'borsam://status') {
      return ok({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ ...versionInfo(), bist: bistStatus(), phone: await ctx.phoneStatus() }, null, 2) }] });
    }
    if (uri === 'borsam://bist30') {
      const scan = await scanBist('bist30', { preset: 'all', limit: 30 }, { phoneCall: ctx.phoneCall, fetchFn: ctx.fetchFn });
      return ok({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(scan, null, 2) }] });
    }
    if (uri === 'borsam://watchlist') {
      if (ctx.role && ctx.role !== 'full') return fail(-32003, 'Telefon takip listesi için tam yetkili MCP_TOKEN gerekir.');
      const wl = await ctx.phoneCall('get_watchlist', {}, 12_000);
      return ok({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(wl, null, 2) }] });
    }
    return fail(-32002, `Resource bulunamadı: ${uri}`);
  }
  if (method === 'prompts/list') return ok({ prompts: MCP_PROMPTS });
  if (method === 'prompts/get') {
    const nm = String(params?.name ?? '');
    const pa = params?.arguments ?? {};
    if (nm === 'tam_teknik_inceleme') {
      const sym = String(pa.symbol ?? 'THYAO').toUpperCase();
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
