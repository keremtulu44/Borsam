// Borsam v7 MCP Streamable HTTP (JSON-RPC 2.0) motoru.
// 23 araç (Bulut: piyasa + teknik analiz + BIST tarayıcı, Telefon: çizim + ekran görüntüsü + takip/alarm)
// + 4 Resource + 2 Prompt.
import {
  getBars, getQuote, searchAssets, scanBist, ANALYSIS_LIMIT,
  closedBars, seriesMeta, barCloseAt,
} from './market.js';
import {
  facts, supportResistance, zoneSet, trendLines, channel, fibonacci,
  structure, patterns, fairValueGaps, orderBlocks, round, cleanTail, isSyntheticBar,
} from './lib/analysis.js';
import { scorecard } from './lib/scorecard.js';
import { bistStatus } from './lib/market-status.js';
import { buildLlmsFull } from './guide.js';
import { okEnvelope, failEnvelope } from './lib/envelope.js';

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
    description: 'BIST seans durumunu (açık/kapalı/açılış öncesi) ve bağlı telefon köprüsü durumunu döndürür.',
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
        limit: { type: 'integer', minimum: 30, maximum: 300, default: 80 },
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
    description: 'Çoklu temaslı, örtüşmesiz destek ve direnç bölgelerini döndürür.',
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
    description: 'BIST 30 veya BIST 50 hisselerini RSI, hacim oranı, EMA20>EMA50, Bollinger sıkışması ve 0–100 skor ile tarayıp genişlik özetiyle döndürür.',
    group: 'cloud',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        universe: { type: 'string', enum: ['bist30', 'bist50'], default: 'bist30' },
        preset: { type: 'string', enum: ['all', 'gainers', 'losers', 'volume', 'score', 'oversold', 'overbought', 'ema', 'squeeze'], default: 'all' },
        minRsi: { type: 'number' },
        maxRsi: { type: 'number' },
        minVolumeRatio: { type: 'number' },
        minScore: { type: 'number' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
    },
  },

  // ---------- Cihaz / Grafik (Telefon Ön Plan & Split Screen) ----------
  {
    name: 'get_phone_status',
    description: 'Bağlı Borsam telefon uygulamasının çevrimiçi, ön plan/split screen, izin profili ve açık varlık durumunu döndürür.',
    group: 'phone',
    mutating: false,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'open_asset',
    description: 'Telefondaki Borsam uygulamasında belirtilen varlığın grafiğini açar (opsiyonel zaman dilimiyle). Zaman dilimi uygulanamazsa ok:true, timeframeApplied:false ve warnings döner; hata fırlatmaz (A3).',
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
    description: 'Telefondaki aktif grafikte canlı çizim katmanı çizer. Katmanlar: destek, trend, kanal, fibonacci, yapi, formasyon, bosluk, orderblock, likidite, plan; veya "clean" ön ayarı (destek + bosluk + orderblock + fibonacci). "destek" bulut get_full_analysis.supportResistance ile aynı tek zone motorunu kullanır. Filtreler: minTouches, exclude (ör. ["fibonacci"]), maxDistancePct. E2: ≥%70 örtüşen bölgeler birleştirilir ve trend/kanal sınırı çift çizilmez. E3: color hex (#rrggbb) veya semantic ("bull"|"bear"|"neutral"); verilmezse fiyatın bölgeye göre konumundan otomatik renk (üstte=kırmızı, altta=yeşil, nötr=mavi). E4: bar koordinatları yüklenen serideki mutlak indekstir; barsBack/barsForward son bardan göreli konum sağlar; aralık dışı render_failed döner.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        layer: { type: 'string', enum: ['destek', 'trend', 'kanal', 'fibonacci', 'yapi', 'formasyon', 'bosluk', 'orderblock', 'likidite', 'plan', 'clean'] },
        symbol: { type: 'string', description: 'Opsiyonel: önce bu varlığı aç' },
        clipToViewport: { type: 'boolean', default: true, description: 'Görünür fiyat aralığı dışına taşan uç noktaları kırpar (eksen patlamasını önler)' },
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
    description: 'Telefondaki grafikte özel zone/line/level/arrow/note/path/channel/fib/scenario çizer. Koordinatlar items içinde (from/to/at/points) veya ayrı points dizisinde {id,bar|time,price} olarak verilebilir. bar mutlak indeks veya barsBack/barsForward ile son bardan görelidir; aralık dışı render_failed + failedIndex + reason + field döner. arrow: points:[{bar,price},{bar,price}], color|semantic, dashed, labelPosition:"start|mid|end", probability:0.25 → "%25" etiketi. Renk hex (#rrggbb) veya semantic "bull"|"bear"|"neutral"; verilmezse otomatik (üstte=bear, altta=bull).',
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
        barsBack: { type: 'integer', minimum: 0, description: 'bar koordinatlarını son bardan geriye göreli yorumla (E4)' },
        barsForward: { type: 'integer', minimum: 0, description: 'bar koordinatlarını son bardan ileriye göreli yorumla (E4)' },
      },
      required: ['items'],
    },
  },
  {
    name: 'clear_drawings',
    description: 'Telefondaki aktif grafikten otomatik çizimleri temizler.',
    group: 'phone',
    mutating: true,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'capture_chart_image',
    description: 'Telefondaki aktif grafiğin güncel ekran görüntüsünü (JPEG base64, <4 MiB) MCP image content olarak döndürür. Uygulamanın ön planda / split screen açık olması gerekir.',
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
  { uri: 'borsam://status', name: 'Sistem ve BIST Seans Durumu', mimeType: 'application/json', description: 'BIST seansı + bağlı telefon durumu' },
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

// Tek mum serisi + tek skor profili: tüm analiz araçları aynı kapanmış, temizlenmiş 220 mum penceresini kullanır.
const analysisBars = (bars, tf) => closedBars(bars, tf);
const analysisMeta = (bars, { tf = 'D', clean, scorecard: sc, isBist = true, rawBars = null, extra = {} } = {}) => {
  const c = clean ?? cleanTail(analysisBars(bars, tf));
  return seriesMeta(rawBars ?? bars, {
    tf, clean: c, scorecard: sc, isBist, seriesLimit: ANALYSIS_LIMIT,
    extra: { syntheticBarsExcluded: (rawBars ?? bars).filter(isSyntheticBar).length, ...extra },
  });
};
const okData = (data, meta = {}, warnings = []) => okEnvelope(data, meta, warnings);
const failData = (error, extra = {}, meta = {}, warnings = []) => failEnvelope(error, extra, meta, warnings);

const SKETCH_KINDS = new Set(['zone', 'line', 'level', 'arrow', 'note', 'path', 'channel', 'fib', 'scenario']);
const KIND_ALIAS = { box: 'zone', rect: 'zone', trend: 'line', hline: 'level', hray: 'level', polyline: 'path', fibonacci: 'fib' };

/** A1/A2/E4: telefon komutundan önce şema ve (mümkünse) bar aralığı doğrulaması. */
function validateSketch(args, bars = null) {
  const items = Array.isArray(args.items) ? args.items : [];
  const failures = [];
  const n = bars?.length ?? null;
  let processed = 0;
  const checkBar = (val, field, index, kind) => {
    if (val == null || typeof val !== 'object') return;
    const raw = val.bar ?? val.index;
    if (raw == null || n == null) return;
    const num = Number(raw);
    if (!Number.isFinite(num)) { failures.push({ index, kind, field, reason: 'bad_bar' }); return; }
    const offset = Number.isFinite(Number(args.barsBack)) ? -Number(args.barsBack)
      : Number.isFinite(Number(args.barsForward)) ? Number(args.barsForward) : null;
    const resolved = offset != null ? n - 1 + offset + num : num;
    if (resolved < 0 || resolved >= n) failures.push({ index, kind, field, reason: 'out_of_range' });
  };
  items.forEach((it, index) => {
    const rawKind = String(it?.kind ?? '').toLowerCase();
    const kind = KIND_ALIAS[rawKind] ?? rawKind;
    if (!SKETCH_KINDS.has(kind)) {
      failures.push({ index, kind: rawKind || null, field: `items[${index}].kind`, reason: 'unsupported_kind' });
      return;
    }
    processed++;
    checkBar(it, `items[${index}].from`, index, kind);
    checkBar(it, `items[${index}].to`, index, kind);
    checkBar(it, `items[${index}].at`, index, kind);
    (Array.isArray(it.points) ? it.points : []).forEach((pt, pi) => checkBar(pt, `items[${index}].points[${pi}].bar`, index, kind));
  });
  (Array.isArray(args.points) ? args.points : []).forEach((pt, pi) => checkBar(pt, `points[${pi}].bar`, 0, 'point'));
  return { processed, skipped: items.length - processed, failures };
}

/** D6/D7: tüm telefon çizim araçlarının ortak yanıt biçimi. */
const drawEnvelope = (res, { tool, args, symbol, timeframe, meta = {} }) => {
  const drawn = Number.isFinite(res?.drawn) ? res.drawn : null;
  const rendered = Number.isFinite(res?.rendered) ? res.rendered : drawn;
  const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
  const common = {
    ok: res?.ok !== false,
    symbol: res?.symbol ?? symbol ?? null,
    timeframe: res?.timeframe ?? timeframe ?? null,
    drawn: drawn ?? 0,
    rendered: rendered ?? 0,
    warnings,
    processed: res?.processed ?? null,
    skipped: res?.skipped ?? null,
  };
  const noPattern = res?.reason === 'no_pattern' || res?.reason === 'empty_result';
  const reason = res?.reason ?? null;
  if (res?.ok === false || res?.error === 'render_failed') {
    return failData('render_failed', {
      ...common,
      tool,
      failedIndex: res?.failedIndex ?? null,
      reason: res?.reason && res.reason !== 'render_failed' ? res.reason : (res?.failures?.[0]?.reason ?? 'render_failed'),
      field: res?.field ?? res?.failures?.[0]?.field ?? null,
      failures: res?.failures ?? [],
    }, meta, warnings);
  }
  if (rendered === 0 && !noPattern) {
    const first = res?.failures?.[0] ?? null;
    return failData('render_failed', {
      ...common,
      tool,
      failedIndex: res?.failedIndex ?? first?.index ?? null,
      reason: first?.reason ?? 'render_failed',
      field: first?.field ?? null,
      failures: res?.failures ?? [],
    }, meta, warnings);
  }
  const { base64: _b64, mimeType: _mime, bytes: _bytes, ok: _ok, drawn: _d, rendered: _r, symbol: _s, timeframe: _tf, warnings: _w, processed: _p, skipped: _sk, summary: _sum, ...extraFields } = res ?? {};
  const payload = {
    ...extraFields,
    ...common,
    tool,
    ...(noPattern ? { reason: 'no_pattern' } : {}),
    ...(res?.summary ? { summary: res.summary } : {}),
    ...(res?.failures?.length ? { failures: res.failures } : {}),
    ...(res?.zoneEngine ? { zoneEngine: res.zoneEngine } : {}),
    meta: {
      ...meta,
      drawn: common.drawn, rendered: common.rendered,
      phoneRenderConfirmed: common.rendered > 0,
      note: 'Grafikteki çizim nesnesi sayısı teyidi; piksel doğrulaması için capture_chart_image kullanın.',
    },
  };
  return okData(payload, meta, warnings);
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
  try {
    if (name === 'search_assets') {
      return okData({ results: searchAssets(args.query, args.limit) }, { source: 'Borsam varlık kataloğu', delayed: false });
    }
    if (name === 'get_market_status') {
      return okData({ bist: bistStatus(), phone: await phoneStatus(), note: 'Yatırım tavsiyesi değildir.' }, { source: 'BIST seans takvimi' });
    }
    if (name === 'get_quote') return okData(await getQuote(args.symbol, mOpts));
    if (name === 'get_candles') {
      const { asset, tf, bars } = await getBars(args.symbol, args.timeframe, args.limit, mOpts);
      const clean = cleanTail(bars);
      return okData({
        symbol: asset.id, timeframe: tf, count: bars.length, candles: bars,
        meta: seriesMeta(bars, { tf, clean, isBist: asset.market === 'BIST', seriesLimit: null, cleanTailAppliedOverride: false, extra: { cleanTailApplied: Boolean(clean.cleanTailApplied) } }),
      }, {}, clean.syntheticBarsExcluded ? [`${clean.syntheticBarsExcluded} adet sıfır hacimli yer tutucu bar tespit edildi; göstergeler bunları kullanmaz.`] : []);
    }
    // Tüm teknik analiz araçları aynı kapanmış, yer tutuculardan arındırılmış 220 mumluk seriyi kullanır.
    const analyze = async () => {
      const { asset, tf, bars } = await getBars(args.symbol, args.timeframe, ANALYSIS_LIMIT, mOpts);
      const clean = cleanTail(analysisBars(bars, tf));
      return { asset, tf, bars: clean.bars, clean, rawBars: bars };
    };
    const warnSynthetic = (clean) => clean.syntheticBarsExcluded
      ? [`${clean.syntheticBarsExcluded} adet sıfır hacimli yer tutucu bar göstergelerden çıkarıldı.`] : [];
    if (name === 'get_scorecard') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const sc = scorecard(bars);
      return okData(
        { symbol: asset.id, timeframe: tf, scorecard: sc, meta: analysisMeta(clean.bars, { tf, clean, rawBars, scorecard: sc, isBist: asset.market === 'BIST' }) },
        {}, warnSynthetic(clean),
      );
    }
    if (name === 'get_support_resistance') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const z = zoneSet(bars);
      return okData({
        symbol: asset.id, timeframe: tf,
        zones: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches })),
        zonesFrom: z.zonesFrom, barsUsed: z.barsUsed, asOf: z.asOf,
        meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }),
      }, {}, warnSynthetic(clean));
    }
    if (name === 'get_structure') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, structure: structure(bars), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_fvg') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const g = fairValueGaps(bars, { max: 4 });
      return okData({ symbol: asset.id, timeframe: tf, fvg: g.map((z) => ({ up: z.up, low: round(z.low), high: round(z.high), time: z.time })), fvgMeta: { limit: 4, returned: g.length }, meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_order_blocks') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, orderBlocks: orderBlocks(bars, { perSide: 2 }).map((z) => ({ up: z.up, low: round(z.low), high: round(z.high), time: z.time })), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_patterns') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, patterns: patterns(bars), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_fibonacci') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, fibonacci: fibonacci(bars), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_trendlines') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, trendLines: trendLines(bars), channel: channel(bars), meta: analysisMeta(bars, { tf, clean, rawBars, isBist: asset.market === 'BIST' }) }, {}, warnSynthetic(clean));
    }
    if (name === 'get_full_analysis') {
      const { asset, tf, bars, clean, rawBars } = await analyze();
      const fvg = fairValueGaps(bars, { max: 4 });
      const sc = scorecard(bars);
      const z = zoneSet(bars);
      return okData({
        symbol: asset.id, name: asset.name, timeframe: tf, bist: bistStatus(),
        facts: facts(bars), scorecard: sc,
        supportResistance: z.zones.map((x) => ({ side: x.side, low: x.low, high: x.high, touches: x.touches })),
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
      const scan = await scanBist(args.universe ?? 'bist30', args, mOpts);
      return okData(scan, scan.meta ?? {});
    }
    if (name === 'get_phone_status') {
      const st = await phoneStatus();
      return okData(st, { source: 'Borsam Telefon Köprüsü', delayed: false });
    }

    // ---------- Telefon köprüsü araçları ----------
    if (name === 'capture_chart_image') {
      const res = await phoneCall('capture_chart_image', args, 20_000);
      if (typeof res?.base64 === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(res.base64) && res.base64.length <= 4 * 1024 * 1024 * 4 / 3) {
        const now = Date.now();
        const deviceMs = res.deviceClock && Number.isFinite(Date.parse(res.deviceClock)) ? Date.parse(res.deviceClock) : null;
        const chartMs = res.chartClock && Number.isFinite(Date.parse(res.chartClock)) ? Date.parse(res.chartClock) : null;
        const capturedMs = res.capturedAt && Number.isFinite(Date.parse(res.capturedAt)) ? Date.parse(res.capturedAt) : deviceMs;
        const spanMs = Number.isFinite(Number(res.barSpanMs)) && Number(res.barSpanMs) > 0 ? Number(res.barSpanMs) : 900_000;
        const deviceSkewMs = deviceMs != null ? Math.abs(now - deviceMs) : null;
        const chartAgeMs = chartMs != null ? Math.abs(now - chartMs) : null;
        // D2: |now-deviceClock| > 5s VEYA |now-chartClock| > 2 bar ise stale.
        const stale = (deviceSkewMs != null && deviceSkewMs > 5000) || (chartAgeMs != null && chartAgeMs > 2 * spanMs);
        const warnings = stale ? ['Kare tazeliği şüpheli (deviceClock >5s veya chartClock >2 bar); capture_chart_image yeniden çağrılmalı.'] : [];
        const meta = {
          asOf: res.chartClock ?? res.asOf ?? null,
          fetchedAt: new Date(now).toISOString(),
          delayed: true,
          timezone: res.timezone ?? 'Europe/Istanbul',
          source: 'Borsam Telefon Grafik Köprüsü',
          scoringProfile: 'full-v1',
          symbol: res.symbol, timeframe: res.timeframe, bytes: res.bytes,
          capturedAt: res.capturedAt ?? null,
          deviceClock: res.deviceClock ?? null,
          chartClock: res.chartClock ?? null,
          barSpanMs: spanMs,
          frameHash: res.frameHash ?? null,
          deviceSkewMs, chartAgeMs,
          stale,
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
        // A3: eski APK'da IQ(...).setTimeframe yoksa grafik yine de açılmış sayılır; hata fırlatılmaz.
        if (/setTimeframe is not a function/i.test(e?.message ?? '')) {
          return okData({
            ok: true, symbol: args.symbol, timeframe: args.timeframe ?? null, timeframeApplied: false,
            warnings: ['Zaman dilimi uygulanamadı (setTimeframe desteklenmiyor); varlık açıldı.'],
          }, { source: 'Borsam Telefon Grafik Köprüsü' }, ['Zaman dilimi uygulanamadı (setTimeframe desteklenmiyor); varlık açıldı.']);
        }
        throw e;
      }
      const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
      return okData({
        ok: res?.ok !== false,
        symbol: res?.symbol ?? args.symbol,
        timeframe: res?.timeframe ?? args.timeframe ?? null,
        timeframeApplied: res?.timeframeApplied ?? Boolean(args.timeframe && res?.timeframe === args.timeframe),
        warnings,
      }, { source: 'Borsam Telefon Grafik Köprüsü' }, warnings);
    }

    if (name === 'draw_layer' || name === 'draw_custom_sketch') {
      let bars = null;
      try {
        const st = await phoneStatus();
        const sym = args.symbol ?? st?.activeAsset;
        if (sym) bars = (await getBars(sym, 'D', ANALYSIS_LIMIT, mOpts)).bars;
      } catch { /* bar doğrulaması opsiyonel */ }
      const check = name === 'draw_custom_sketch' ? validateSketch(args, bars) : null;
      if (check?.failures?.length) {
        const first = check.failures[0];
        return failData('render_failed', {
          tool: name, ok: false, drawn: 0, rendered: 0,
          processed: check.processed, skipped: check.skipped,
          failedIndex: first.index, reason: first.reason, field: first.field,
          failures: check.failures, warnings: [], symbol: null, timeframe: null,
        });
      }
      const res = await phoneCall(name, args, 18_000);
      const st = await phoneStatus().catch(() => ({}));
      return drawEnvelope(res, {
        tool: name, args,
        symbol: args.symbol ?? st?.activeAsset ?? null,
        timeframe: st?.activeTf ?? null,
        meta: { source: 'Borsam Telefon Grafik Köprüsü', ...(check ? { processed: check.processed, skipped: check.skipped } : {}) },
      });
    }

    if (name === 'clear_drawings') {
      const res = await phoneCall('clear_drawings', args, 18_000);
      const st = await phoneStatus().catch(() => ({}));
      const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
      return okData({
        ok: res?.ok !== false,
        symbol: res?.symbol ?? st?.activeAsset ?? null,
        timeframe: res?.timeframe ?? st?.activeTf ?? null,
        drawn: 0, rendered: 0, cleared: res?.cleared ?? 0, warnings,
      }, { source: 'Borsam Telefon Grafik Köprüsü' }, warnings);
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
      serverInfo: { name: 'borsam-mcp', version: '7.1.0' },
      instructions: 'Borsam v7.1 Hibrit MCP. Önce GET /guide veya resource borsam://guide okuyun. Bulut araçları (analiz, tarama, fiyat) 7/24 çalışır; çizim/ekran görüntüsü araçları telefon ön planda / split screen açıkken çalışır. HTTP 1010 alırsanız açık bir User-Agent (ör. curl/8.5.0) ekleyin. Çizim yanıtındaki drawn/rendered=0 render_failed demektir.',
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
      return ok({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify({ bist: bistStatus(), phone: await ctx.phoneStatus() }, null, 2) }] });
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
