// Borsam v7 MCP Streamable HTTP (JSON-RPC 2.0) motoru.
// 23 araç (Bulut: piyasa + teknik analiz + BIST tarayıcı, Telefon: çizim + ekran görüntüsü + takip/alarm)
// + 4 Resource + 2 Prompt.
import {
  getBars, getQuote, searchAssets, scanBist, ANALYSIS_LIMIT,
} from './market.js';
import {
  facts, supportResistance, trendLines, channel, fibonacci,
  structure, patterns, fairValueGaps, orderBlocks, round, cleanTail,
} from './lib/analysis.js';
import { scorecard } from './lib/scorecard.js';
import { bistStatus } from './lib/market-status.js';
import { buildLlmsFull } from './guide.js';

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
    description: 'Telefondaki Borsam uygulamasında belirtilen varlığın grafiğini açar (opsiyonel zaman dilimiyle).',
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
    description: 'Telefondaki aktif grafikte canlı çizim katmanı çizer. Katmanlar: destek, trend, kanal, fibonacci, yapi, formasyon, bosluk, orderblock, likidite, plan; veya "clean" ön ayarı (destek + bosluk + orderblock + fibonacci). Yanıt drawn/rendered nesne sayısını doğrular; 0 ise isError döner.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        layer: { type: 'string', enum: ['destek', 'trend', 'kanal', 'fibonacci', 'yapi', 'formasyon', 'bosluk', 'orderblock', 'likidite', 'plan', 'clean'] },
        symbol: { type: 'string', description: 'Opsiyonel: önce bu varlığı aç' },
        clipToViewport: { type: 'boolean', default: true, description: 'Görünür fiyat aralığı dışına taşan uç noktaları kırpar (eksen patlamasını önler)' },
      },
      required: ['layer'],
    },
  },
  {
    name: 'draw_custom_sketch',
    description: 'Telefondaki grafikte özel bölge/çizgi/seviye/not çizer. Koordinatlar items içinde (from/to/at/points) veya ayrı points dizisinde {id,time,price} olarak verilebilir; eksik kimlikler otomatik atanır. Yanıt drawn nesne sayısını doğrular.',
    group: 'phone',
    mutating: true,
    inputSchema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          description: '[{kind:"zone"|"line"|"level"|"note"|"path"|"channel"|"fib"|"scenario", label|name, tone:"up"|"down"|"warn", from, to, at, through, points:[{id,time,price}|"P1"]}]',
          items: { type: 'object' },
        },
        points: {
          type: 'array',
          description: 'Opsiyonel ortak nokta kataloğu: [{id:"P1", time: epochMs, price: number}]',
          items: { type: 'object' },
        },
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

const asText = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });

// Tek mum serisi + tek skor profili: tüm analiz araçları aynı temizlenmiş 220 mum penceresini kullanır.
const analysisBars = (bars) => cleanTail(bars).bars;
const seriesMeta = (bars, extra = {}) => ({
  source: 'Yahoo Finance (Cloudflare Worker)',
  delayed: true,
  timezone: 'Europe/Istanbul',
  scoringProfile: 'full-v1',
  seriesLimit: ANALYSIS_LIMIT,
  barCount: bars.length,
  fetchedAt: new Date().toISOString(),
  asOf: bars.length ? new Date(bars.at(-1).time).toISOString() : null,
  cleanTailApplied: true,
  disclaimer: 'Veriler gecikmelidir; yatırım tavsiyesi değildir.',
  ...extra,
});
const okData = (data) => asText({ ok: true, ...data });
const failData = (error, extra = {}) => ({ isError: true, ...asText({ ok: false, error, ...extra }) });

export async function runTool(name, args = {}, ctx = {}) {
  const { phoneCall, phoneStatus, role = 'full', fetchFn = null } = ctx;
  const spec = MCP_TOOLS.find((t) => t.name === name);
  if (!spec) return { isError: true, ...asText({ error: `Bilinmeyen araç: ${name}` }) };
  // Telefon köprüsü (okuma dahil: ekran görüntüsü/takip listesi) yalnızca tam yetkili MCP_TOKEN ile açılır.
  if (role !== 'full' && (spec.group === 'phone' || spec.mutating)) {
    return { isError: true, ...asText({ error: `Bu araç (${name}) tam yetkili MCP_TOKEN ister. READONLY_TOKEN ile çağrılamaz.` }) };
  }

  const mOpts = { phoneCall, fetchFn };
  try {
    if (name === 'search_assets') return okData({ results: searchAssets(args.query, args.limit), meta: { source: 'Borsam varlık kataloğu', delayed: false, timezone: 'Europe/Istanbul' } });
    if (name === 'get_market_status') return okData({ bist: bistStatus(), phone: await phoneStatus(), note: 'Yatırım tavsiyesi değildir.', meta: { source: 'BIST seans takvimi', delayed: true, timezone: 'Europe/Istanbul' } });
    if (name === 'get_quote') return okData(await getQuote(args.symbol, mOpts));
    if (name === 'get_candles') {
      const { asset, tf, bars } = await getBars(args.symbol, args.timeframe, args.limit, mOpts);
      return okData({ symbol: asset.id, timeframe: tf, count: bars.length, candles: bars, meta: seriesMeta(bars, { cleanTailApplied: false, seriesLimit: null }) });
    }
    // Tüm teknik analiz araçları aynı 220 mumluk, bölünme sonrası temizlenmiş seriyi kullanır.
    const analyze = async () => {
      const { asset, tf, bars } = await getBars(args.symbol, args.timeframe, ANALYSIS_LIMIT, mOpts);
      return { asset, tf, bars: analysisBars(bars) };
    };
    if (name === 'get_scorecard') {
      const { asset, tf, bars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, scorecard: scorecard(bars), meta: seriesMeta(bars) });
    }
    if (name === 'get_support_resistance') {
      const { asset, tf, bars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, zones: supportResistance(bars).map((z) => ({ side: z.side, low: round(z.low), high: round(z.high), touches: z.touches })), meta: seriesMeta(bars) });
    }
    if (name === 'get_structure') {
      const { asset, tf, bars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, structure: structure(bars), meta: seriesMeta(bars) });
    }
    if (name === 'get_fvg') {
      const { asset, tf, bars } = await analyze();
      const g = fairValueGaps(bars, { max: 4 });
      return okData({ symbol: asset.id, timeframe: tf, fvg: g.map((z) => ({ up: z.up, low: round(z.low), high: round(z.high), time: z.time })), fvgMeta: { limit: 4, returned: g.length }, meta: seriesMeta(bars) });
    }
    if (name === 'get_order_blocks') {
      const { asset, tf, bars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, orderBlocks: orderBlocks(bars, { perSide: 2 }).map((z) => ({ up: z.up, low: round(z.low), high: round(z.high), time: z.time })), meta: seriesMeta(bars) });
    }
    if (name === 'get_patterns') {
      const { asset, tf, bars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, patterns: patterns(bars), meta: seriesMeta(bars) });
    }
    if (name === 'get_fibonacci') {
      const { asset, tf, bars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, fibonacci: fibonacci(bars), meta: seriesMeta(bars) });
    }
    if (name === 'get_trendlines') {
      const { asset, tf, bars } = await analyze();
      return okData({ symbol: asset.id, timeframe: tf, trendLines: trendLines(bars), channel: channel(bars), meta: seriesMeta(bars) });
    }
    if (name === 'get_full_analysis') {
      const { asset, tf, bars } = await analyze();
      const fvg = fairValueGaps(bars, { max: 4 });
      return okData({
        symbol: asset.id,
        name: asset.name,
        timeframe: tf,
        bist: bistStatus(),
        facts: facts(bars),
        scorecard: scorecard(bars),
        supportResistance: supportResistance(bars).map((z) => ({ side: z.side, low: round(z.low), high: round(z.high), touches: z.touches })),
        structure: structure(bars),
        fvg: fvg.map((z) => ({ up: z.up, low: round(z.low), high: round(z.high) })),
        fvgMeta: { limit: 4, returned: fvg.length },
        orderBlocks: orderBlocks(bars, { perSide: 2 }).map((z) => ({ up: z.up, low: round(z.low), high: round(z.high) })),
        patterns: patterns(bars),
        fibonacci: fibonacci(bars),
        disclaimer: 'Veriler gecikmelidir; yatırım tavsiyesi değildir.',
        meta: seriesMeta(bars),
      });
    }
    if (name === 'scan_bist') return okData(await scanBist(args.universe ?? 'bist30', args, mOpts));
    if (name === 'get_phone_status') return okData(await phoneStatus());

    // Telefon köprüsü araçları
    if (name === 'capture_chart_image') {
      const res = await phoneCall('capture_chart_image', args, 20_000);
      if (typeof res?.base64 === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(res.base64) && res.base64.length <= 4 * 1024 * 1024 * 4 / 3) {
        const ageMs = res.capturedAt && Number.isFinite(Date.parse(res.capturedAt)) ? Date.now() - Date.parse(res.capturedAt) : null;
        const stale = ageMs != null && ageMs > 5000;
        const meta = {
          symbol: res.symbol, timeframe: res.timeframe, bytes: res.bytes,
          capturedAt: res.capturedAt ?? null, deviceClock: res.deviceClock ?? null,
          timezone: res.timezone ?? 'Europe/Istanbul', frameHash: res.frameHash ?? null,
          ageMs, stale,
          warnings: stale ? ['Kare 5 saniyeden eski; capture_chart_image yeniden çağrılmalı.'] : [],
        };
        return {
          content: [
            { type: 'image', data: res.base64, mimeType: res.mimeType || 'image/jpeg' },
            { type: 'text', text: JSON.stringify(meta) },
          ],
        };
      }
      if (res?.base64) return failData('Ekran görüntüsü geçersiz veya 4 MiB sınırını aşıyor.');
      return okData(res);
    }
    // Çizim sonrası nesne sayısı teyidi: 0 nesne çizildiyse ok:true dönme (H-01).
    if (name === 'draw_layer' || name === 'draw_custom_sketch') {
      const res = await phoneCall(name, args, 18_000);
      const drawn = Number.isFinite(res?.drawn) ? res.drawn : null;
      const rendered = Number.isFinite(res?.rendered) ? res.rendered : drawn;
      if (res?.ok === false || rendered === 0) {
        return failData('render_failed', { tool: name, drawn, rendered, phone: res });
      }
      return okData({
        ...res,
        meta: {
          drawn, rendered,
          phoneRenderConfirmed: rendered != null && rendered > 0,
          note: 'Grafikteki çizim nesnesi sayısı teyidi; piksel doğrulaması için capture_chart_image kullanın.',
        },
      });
    }
    return okData(await phoneCall(name, args, 18_000));
  } catch (e) {
    return { isError: true, ...asText({ error: e.message || String(e), tool: name }) };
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
