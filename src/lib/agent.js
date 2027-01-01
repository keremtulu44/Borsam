// Borsam v7.5.0 — Ajan Sözleşmesi çekirdeği (agent contract).
//
// Amaç: güçlü bir ajanın MCP'yi kullanırken (1) aynı işi tekrar tekrar yapmaması,
// (2) başarısız çağrıyı kör döngüye çevirmemesi, (3) her sayının nereden geldiğini
// kanıtıyla görebilmesi ve (4) yatırım tavsiyesi/manipülasyon üretmemesi.
//
// Bu modül AĞ YAPMAZ ve DOM'A DOKUNMAZ; saf, deterministik ve test edilebilir.
// Durum (oturum defteri) Worker isolate belleğinde tutulur: en-iyi-çaba (best effort)
// ve sessionKey ile izole edilir. Kalıcı denetim gerektiğinde relay DO'ya taşınabilir.

import { APPROVAL_PROTOCOL_VERSION, normalizeTimeframe } from '../../shared/approval-contract.js';

// Telefon async approval sözleşmesiyle Worker sözleşmesi tek kaynaktan beslenir.
export const CONTRACT_VERSION = APPROVAL_PROTOCOL_VERSION;

/** Bütçe/eşik ayarları (test ve kurulum için dışarıdan geçersiz kılınabilir). */
export const AGENT_LIMITS = {
  // 1 dakikalık KAYAN pencere, maliyet birimi cinsinden.
  // (Denetim 2027-01-01: eskiden sabit pencereydi; pencere sınırında iki katı
  //  harcama yapılabiliyordu. Artık önceki pencerenin süresi geçmeyen payı taşınır.)
  readCostPerMinute: 180,
  phoneCostPerMinute: 90, // v7.6: 45 -> 90 (güçlü ajan iş akışı: Pine turları/capture/replay adımları)
  scanCostPerMinute: 24,
  // Aynı girdiyle yapılan okuma çağrısı bu süre içinde yeniden çalıştırılmaz.
  readReuseMs: 2_000,
  // Telefonu değiştiren komutlar bu süre boyunca tekrar gönderilmez (çizim spam'i biter).
  mutationCooldownMs: 8_000,
  // Çizim komutları daha uzun süre bastırılır: aynı çizim 20 sn içinde yeniden çizilmez.
  drawCooldownMs: 20_000,
  // Aynı girdiyle üst üste bu kadar hata = döngü; ajan durdurulur.
  failureLoopThreshold: 3,
  failureLoopWindowMs: 120_000,
  // Defter boyutları.
  sessionTtlMs: 6 * 3_600_000,
  maxSessions: 300,
  maxEvents: 60,
  maxCachedResults: 240,
  // Bütçe penceresi genişliği (kayan pencere: önceki pencerenin payı ile).
  windowMs: 60_000,
  // Sonuç önbelleği sınırları — 2027-01-01 denetimi: eskiden yalnız adet tavanı
  // vardı; 2500 barlık mum zarfları 240 adet × 300 oturum boyunca isolate
  // belleğinde kalabiliyordu. TTL + bayt eşiği ile budanır.
  cacheTtlMs: 5 * 60_000,
  maxCachedBytesPerResult: 220_000,
};

/** Araç başına sözleşme: insan başlığı, maliyet, maliyet sınıfı ve notlar. */
export const TOOL_CONTRACT = {
  search_assets: { title: 'Varlık ara', cost: 1 },
  get_market_status: { title: 'Piyasa durumu', cost: 1 },
  get_quote: { title: 'Anlık fiyat', cost: 2 },
  get_candles: { title: 'Mum verisi', cost: 2 },
  get_full_analysis: { title: 'Tam teknik analiz', cost: 4 },
  get_scorecard: { title: 'Skor kartı', cost: 3 },
  get_support_resistance: { title: 'Destek/direnç', cost: 3 },
  get_structure: { title: 'Piyasa yapısı', cost: 3 },
  get_fvg: { title: 'FVG boşlukları', cost: 3 },
  get_order_blocks: { title: 'Order block', cost: 3 },
  get_patterns: { title: 'Formasyonlar', cost: 3 },
  get_fibonacci: { title: 'Fibonacci', cost: 3 },
  get_trendlines: { title: 'Trend çizgileri', cost: 3 },
  scan_bist: { title: 'BIST taraması', cost: 8, bucket: 'scan' },
  get_data_health: { title: 'Veri sağlığı', cost: 2 },
  get_session_digest: { title: 'Ajan oturum özeti', cost: 0 },
  get_agent_contract: { title: 'Ajan sözleşmesi', cost: 0 },
  get_phone_status: { title: 'Telefon durumu', cost: 1, bucket: 'phone' },
  get_proposal_status: { title: 'Onay proposal durumu', cost: 0, bucket: 'phone' },
  open_asset: { title: 'Grafiği aç', cost: 3, bucket: 'phone' },
  draw_layer: { title: 'Katman çiz', cost: 4, bucket: 'phone' },
  draw_custom_sketch: { title: 'Serbest çizim', cost: 4, bucket: 'phone' },
  clear_drawings: { title: 'Çizimleri temizle', cost: 2, bucket: 'phone' },
  list_drawings: { title: 'Çizimleri listele', cost: 1, bucket: 'phone' },
  delete_drawings: { title: 'Çizim sil', cost: 2, bucket: 'phone' },
  undo_drawing: { title: 'Çizimi geri al', cost: 1, bucket: 'phone' },
  capture_chart_image: { title: 'Ekran görüntüsü', cost: 5, bucket: 'phone' },
  get_watchlist: { title: 'Takip listesi', cost: 1, bucket: 'phone' },
  toggle_watchlist: { title: 'Takibe al/çıkar', cost: 2, bucket: 'phone' },
  manage_alerts: { title: 'Alarm yönetimi', cost: 2, bucket: 'phone' },
  // v7.6 — özgürlük paketi: göz (durum/görünüm), replay, indikatör ve Pine kontrolü.
  get_chart_state: { title: 'Grafik durumu', cost: 1, bucket: 'phone' },
  set_viewport: { title: 'Görünüm ayarla', cost: 1, bucket: 'phone' },
  manage_replay: { title: 'Replay kontrolü', cost: 1, bucket: 'phone' },
  manage_indicators: { title: 'İndikatör yönetimi', cost: 2, bucket: 'phone' },
  run_pine: { title: 'Pine çalıştır', cost: 6, bucket: 'phone' },
  get_pine_output: { title: 'Pine çıktısı', cost: 2, bucket: 'phone' },
  test_signal: { title: 'Sinyal geçmiş testi', cost: 4 },
  get_indicator_series: { title: 'İndikatör serileri', cost: 3 },
  measure: { title: 'İki nokta ölçümü', cost: 2 },
  get_confluence: { title: 'TF kesişim haritası', cost: 6 },
};

/** Açıkça işaretlenmesi gereken yıkıcı/etkileşimli araçlar (MCP annotations). */
const ANNOTATION_OVERRIDES = {
  clear_drawings: { destructiveHint: true, idempotentHint: true },
  delete_drawings: { destructiveHint: true },
  manage_alerts: { destructiveHint: true },
  undo_drawing: { destructiveHint: false, idempotentHint: false },
  open_asset: { readOnlyHint: false, idempotentHint: true, destructiveHint: false },
  toggle_watchlist: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  draw_layer: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  draw_custom_sketch: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  get_session_digest: { readOnlyHint: true },
  get_chart_state: { readOnlyHint: true, destructiveHint: false },
  get_pine_output: { readOnlyHint: true, destructiveHint: false },
};

export const toolCost = (name) => TOOL_CONTRACT[name]?.cost ?? 2;
export const costBucket = (name, mutating) =>
  TOOL_CONTRACT[name]?.bucket ?? (mutating ? 'phone' : 'read');

/** MCP 2025-06-18 tool annotations + başlık. */
export function annotationsFor(spec = {}) {
  const name = spec.name;
  const override = ANNOTATION_OVERRIDES[name] ?? {};
  // Telefon grubu tek başına mutasyon anlamına gelmez. Salt-okunur telefon
  // araçları da readOnlyHint:true olmalı; bilinmeyen bayrak ise fail-closed.
  const readOnly = override.readOnlyHint ?? spec.mutating === false;
  return {
    title: TOOL_CONTRACT[name]?.title ?? name,
    readOnlyHint: readOnly,
    destructiveHint: override.destructiveHint ?? false,
    idempotentHint: override.idempotentHint ?? readOnly,
    openWorldHint: true, // veriler dış kaynaktan (Yahoo/telefon) gelir
  };
}

/** Ortak zarf için outputSchema — MCP istemcileri structuredContent'i doğrulayabilir. */
export const ENVELOPE_OUTPUT_SCHEMA = {
  type: 'object',
  required: ['ok', 'data', 'meta'],
  additionalProperties: true,
  properties: {
    ok: { type: 'boolean' },
    data: { type: ['object', 'null'], additionalProperties: true },
    meta: { type: 'object', additionalProperties: true },
    warnings: { type: 'array', items: { type: 'string' } },
    error: { description: 'Hata mesajı ya da nesne; ok:false iken doludur.' },
    errorInfo: {
      type: 'object',
      additionalProperties: true,
      properties: {
        code: { type: 'string' },
        retryable: { type: 'boolean' },
        retryAfterMs: { type: 'integer' },
        stopRepeat: { type: 'boolean' },
        guidance: { type: 'string' },
      },
    },
  },
};

/** tools/list için: ad/açıklama/şema + title, annotations, outputSchema. */
export function decorateTools(tools = []) {
  return tools.map((t) => ({
    name: t.name,
    title: TOOL_CONTRACT[t.name]?.title ?? t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    outputSchema: ENVELOPE_OUTPUT_SCHEMA,
    annotations: annotationsFor(t),
  }));
}

// ------------------------------------------------------------------ güven protokolü
/**
 * v7.5.0 (güven kalibrasyonu): ajanın "bu çizim doğru mu?" sorusunu sezgisiyle değil,
 * sıralı bir sistemle yanıtlaması için tanımlı protokol.
 *
 * Temel ilke: **bir sinyal, ölçtüğünden daha güçlü bir hüküm bildirmez.**
 * `verified` yalnızca "nesne ekrana çizildi" demektir; seviyenin doğruluğu, yerleşimin
 * uygunluğu ve analizin isabeti çizim araçlarıyla ÖLÇÜLMEZ.
 */
export const TRUST_PROTOCOL = {
  version: '2026-12-25.t2',
  principle: 'Bir sinyal, ölçtüğünden daha güçlü bir hüküm bildirmez.',
  claims: {
    analysis: {
      canSay: ['seviye', 'skor ve bileşenleri', 'trend/yapı', 'veri sağlığı'],
      cannotSay: ['fiyatın geleceği', 'kazanç teminatı', 'kesinlik', 'alım-satım yönlendirmesi'],
      mustCite: ['symbol', 'timeframe', 'asOf'],
      note: 'Sayısal iddialar yalnız analiz araçlarından gelir ve sembol + zaman dilimi + asOf ile anılır.',
    },
    render: {
      canSay: ['ekrana çizildi', 'kaç nesne göründü', 'kare zamanı'],
      cannotSay: ['seviye doğru', 'iyi bir yerde', 'analiz onaylandı', 'çizim kanıt'],
    },
  },
  steps: [
    { id: 'S1', rule: 'Sayıyı analiz aracından al; çizimden ya da ekran görüntüsünden sayı üretme.' },
    { id: 'S2', rule: 'Çizim yaptıysan yalnızca "çizildi/göründü" de; "doğrulandı" ya da "iyi bir yerde" deme. Kaç nesnenin gerçekten göründüğünü söyle (render.status + render.rendered).' },
    { id: 'S3', rule: 'Ekran görüntüsü kayıttır: kare zamanına ve parmak izine bak; aynı kare tekrar alındıysa yeni kanıt sayma (redundant).' },
    { id: 'S4', rule: 'Kaynak yoksa veya veri bayatsa iddiayı yükseltme; durumu kullanıcıya söyle.' },
    { id: 'S5', rule: 'Emin değilsen "emin değilim" de; belirsizliği tahminle doldurma.' },
    { id: 'S6', rule: 'Çizimler zaman dilimine özeldir: 15dk çizimi günlük grafik için kanıt değildir. TF değişince çizimi yeniden yap ve yeniden doğrula.' },
    { id: 'S7', rule: 'render.status: complete | rendered | partial | empty | cached. partial/empty ise "tamamı çizildi" deme; empty ise çizilemediğini söyle.' },
  ],
};

/** Sunum (render/kare) araçları: iddia taşımaz, yalnızca ne olduğunu kaydeder. */
const PRESENTATION_TOOLS = new Set(['draw_layer', 'draw_custom_sketch', 'capture_chart_image', 'list_drawings']);
// v7.6: grafik durumu salt-okunur telemetridir (get_phone_status ile aynı iddia sınıfı).
const DEVICE_STATE_TOOLS = new Set(['get_phone_status', 'get_chart_state']);
/** Sayı üreten analiz araçları (çizim öncesi kaynak kontrolü için). */
const ANALYSIS_TOOLS = new Set([
  'get_full_analysis', 'get_scorecard', 'get_support_resistance', 'get_structure', 'get_fvg',
  'get_order_blocks', 'get_patterns', 'get_fibonacci', 'get_trendlines', 'get_quote', 'get_candles',
  // v7.6: geçmiş test ve ölçüm de sayı üretir — atıf (symbol+timeframe+asOf) zorunlu.
  'test_signal', 'get_indicator_series', 'measure', 'get_confluence',
]);
/** Anlık görüntü/seri araçları: sayı var, yorum yok. Zaman dilimi kavramı her zaman uygulanmaz. */
const QUOTE_TOOLS = new Set(['get_quote', 'get_candles']);
/**
 * DENETİM 2027-01-01 (W3): 40 araçtan 19'u iddia sınıfı olmadan generic 'meta'
 * kutusuna düşüyordu — `scan_bist` (skor/RSI/fiyat döndürür ama 'meta' iddia
 * edemez), `clear/delete/undo_drawing`, `run_pine`, `get_pine_output` gibi.
 * Aşağıdaki üç sınıf bu araçları bilinçli birer iddia türüne bağlar; claimPolicyFor
 * artık her aracı bir sınıfa yerleştirir ve `test/agent-ledger.test.mjs` bunu kilitler.
 */
/** Çok satırlı veri kümesi: tek sembol değil, evren + tarama damgası ile anılır. */
const DATASET_TOOLS = new Set(['scan_bist']);
/** Cihazı değiştiren/ziyaret eden komutlar: "ne yapıldı" kaydı, analiz iddiası değil. */
const MUTATION_TOOLS = new Set([
  'open_asset', 'set_viewport', 'clear_drawings', 'delete_drawings', 'undo_drawing',
  'toggle_watchlist', 'manage_alerts', 'manage_indicators', 'manage_replay', 'run_pine',
]);
/** Cihazda türetilmiş sayı serisi (Pine çıktıları): sayı var, seviye hükmü yok. */
const SERIES_TOOLS = new Set(['get_pine_output']);
/** Bilinçli olarak generic 'meta' sınıfta kalan araçlar (yalnız protokol/katalog bilgisi). */
const META_TOOLS = new Set([
  'search_assets', 'get_market_status', 'get_data_health', 'get_session_digest',
  'get_agent_contract', 'get_proposal_status', 'get_watchlist',
]);

/** Her yanıtın hangi iddiayı taşıyabileceği: tüm araçlarda aynı biçim (hafif denetim). */
export function claimPolicyFor(tool) {
  const base = { protocol: 'S1', cannotSay: ['fiyatın geleceği', 'kazanç teminatı'] };
  if (PRESENTATION_TOOLS.has(tool)) {
    return {
      kind: tool === 'capture_chart_image' ? 'frame_record' : 'render_record',
      authority: 'presentation_only',
      canSay: tool === 'capture_chart_image' ? ['kare zamanı', 'ekranda ne olduğu'] : ['ekrana çizildi', 'görünen nesne sayısı'],
      cannotSay: ['seviyenin doğruluğu', 'yerleşimin uygunluğu', 'analizin onaylanması'],
      verifiedMeans: tool === 'capture_chart_image' ? null : 'yalnızca "nesne ekrana çizildi"',
      scopeIsolated: true,
      scopeNote: 'Bu kayıt yalnız çağrıdaki sembol + zaman dilimi için geçerlidir; başka TF\'ye taşınmaz (S6).',
      protocol: 'S2',
    };
  }
  if (DEVICE_STATE_TOOLS.has(tool)) {
    return { ...base, kind: 'device_state', authority: 'telemetry', canSay: ['bağlantı durumu', 'aktif sembol/zaman dilimi'], cannotSay: ['analiz', 'seviye'] };
  }
  if (QUOTE_TOOLS.has(tool)) {
    return {
      kind: 'quote',
      authority: 'computed',
      canSay: ['fiyat', 'değişim yüzdesi', 'bar zamanı', 'seri uzunluğu'],
      cannotSay: ['fiyatın geleceği', 'kazanç teminatı', 'kesinlik', 'alım-satım yönlendirmesi', 'çizimden türetilmiş sayı'],
      // Fiyatın zaman dilimi olmayabilir; sembol ve asOf ZORUNLU.
      mustCite: ['symbol', 'asOf'],
      freshnessRequired: true,
      protocol: 'S1',
    };
  }
  if (ANALYSIS_TOOLS.has(tool)) {
    return {
      kind: 'analysis',
      authority: 'computed',
      // Analiz iddiası en güçlü iddiadır ama sınırsız değildir: kaynağı ve zamanı gösterilmeden aktarılamaz.
      canSay: ['seviye', 'skor ve bileşenleri', 'trend/yapı', 'formasyon/FVG/OB tespiti'],
      cannotSay: ['fiyatın geleceği', 'kazanç teminatı', 'kesinlik', 'alım-satım yönlendirmesi', 'çizimden türetilmiş sayı'],
      mustCite: ['symbol', 'timeframe', 'asOf'],
      freshnessRequired: true,
      protocol: 'S1',
    };
  }
  if (DATASET_TOOLS.has(tool)) {
    return {
      kind: 'dataset',
      authority: 'computed',
      canSay: ['tarama satırları (skor, RSI, hacim oranı, EMA, değişim)', 'genişlik sayımları', 'eşit skor grupları (tieGroup)', 'uygulanan filtre ve preset'],
      cannotSay: ['fiyatın geleceği', 'kazanç teminatı', 'kesinlik', 'alım-satım yönlendirmesi', 'liste seçim hükmü', 'satır sayısından tek hisse hükmü'],
      // Evrenin tek sembolü yoktur; atıf universe + timeframe + tarama damgasıdır.
      mustCite: ['universe', 'timeframe', 'scannedAt'],
      rowCitation: 'asOf',
      freshnessRequired: true,
      protocol: 'S1',
      note: 'Her satır kendi asOf değerini taşır; taramanın geneli scannedAt ile anılır. Genişlik sayımı tek hisse hükmü değildir (S4).',
    };
  }
  if (MUTATION_TOOLS.has(tool)) {
    return {
      kind: 'mutation_record',
      authority: 'device_state',
      canSay: ['komutun cihazda uygulandığı', 'kaç nesne/öğe etkilendiği', 'aktif varlık, görünüm ve izin durumu'],
      cannotSay: ['seviyenin doğruluğu', 'analizin onaylanması', 'ekranın tamamının doğru olduğu', 'fiyatın geleceği', 'kazanç teminatı', 'alım-satım yönlendirmesi'],
      verifiedMeans: 'yalnızca "komut cihazda uygulandı"',
      scopeIsolated: true,
      scopeNote: "Bu kayıt yalnız çağrıdaki varlık/görünüm ve zaman dilimi için geçerlidir; başka TF'ye taşınmaz (S6).",
      protocol: 'S2',
    };
  }
  if (SERIES_TOOLS.has(tool)) {
    return {
      kind: 'series',
      authority: 'computed',
      canSay: ['Pine çıktısının seri değerleri', 'çalıştırılan script/kimlik', 'üretim bar sayısı'],
      cannotSay: ['fiyatın geleceği', 'kazanç teminatı', 'alım-satım yönlendirmesi', 'seviyenin doğruluğu', 'çizimden türetilmiş sayı'],
      mustCite: ['symbol', 'timeframe'],
      freshnessRequired: true,
      protocol: 'S1',
      note: 'Cihazda türetilmiş seridir: bulut analiz motorunun seviye/skor hükmü yerine geçmez (S1/S4).',
    };
  }
  // Bilinçli 'meta' kümesi: yalnız sözleşme/katalog/oturum bilgisi taşır.
  if (META_TOOLS.has(tool)) {
    return { ...base, kind: 'meta', authority: 'meta', canSay: ['sözleşme/oturum bilgisi', 'varlık kataloğu eşleşmesi', 'seans ve sürüm durumu'], cannotSay: ['fiyat', 'seviye', 'skor', 'alım-satım yönlendirmesi'] };
  }
  // Tanımsız/yeni araç: iddia sınıfı uydurulmaz, en dar okuma (fail-closed).
  return {
    ...base,
    kind: 'unclassified',
    authority: 'none',
    unclassified: true,
    canSay: [],
    cannotSay: ['fiyat', 'seviye', 'skor', 'analiz hükmü', 'çizim doğrulaması', 'alım-satım yönlendirmesi'],
    protocol: 'S5',
    note: 'Bu araç için tanımlı iddia sınıfı yok; yanıt tek başına kanıt olarak sunulmaz (S5).',
  };
}

/** Sınıfı bilinçli olarak 'meta' olan araçlar (test: yeni araç sessizce buraya düşmesin). */
export const CLAIM_CLASSES = {
  presentation: [...PRESENTATION_TOOLS],
  deviceState: [...DEVICE_STATE_TOOLS],
  quote: [...QUOTE_TOOLS],
  analysis: [...ANALYSIS_TOOLS],
  dataset: [...DATASET_TOOLS],
  mutation: [...MUTATION_TOOLS],
  series: [...SERIES_TOOLS],
  meta: [...META_TOOLS],
};

/** Bir aracın iddia sınıfını döndürür; 'unclassified' = sözleşmede tanımı yok. */
export function claimClassOf(tool) {
  return claimPolicyFor(tool).kind;
}

// ------------------------------------------------------------------ hata sözleşmesi
/**
 * Kararlı hata kodları. `retryable:false` olan bir çağrıyı ajan AYNEN tekrarlamamalı;
 * `guidance` alanı ne yapılacağını söyler. `stopRepeat:true` = çağrıyı bırak.
 */
export const ERROR_CODES = {
  invalid_timeframe: { retryable: false, guidance: 'timeframe: 1,5,15,30,60,120,240,D,W,M (veya 15m/1h/4h/1d).' },
  invalid_enum: { retryable: false, guidance: 'allowed[] listesinden bir değer seç; tahmin etme.' },
  invalid_value: { retryable: false, guidance: 'Sayısal alanı geçerli aralıkta gönder.' },
  invalid_universe: { retryable: false, guidance: 'universe: bist30 veya bist50 olmalı.' },
  invalid_preset: { retryable: false, guidance: 'allowed[] içindeki tarama preset’lerinden birini seç.' },
  invalid_filter: { retryable: false, guidance: 'Filtre alanını sayısal ve geçerli aralıkta gönder.' },
  data_unavailable: { retryable: true, guidance: 'Veri sağlayıcısını ve sembolü kontrol edip kısa süre sonra yeniden dene.' },
  measure_needs_two_points: { retryable: false, guidance: 'measure için from ve to noktalarının ikisini de ver.' },
  highlight_needs_range: { retryable: false, guidance: 'highlight için from ve to bar aralığını ver.' },
  filter_out_of_range: { retryable: false, guidance: 'filtersApplied içindeki kelepçelenmiş değer kullanıldı.' },
  invalid_label_position: { retryable: false, guidance: 'labelPosition: start | mid | end.' },
  invalid_label_anchor: { retryable: false, guidance: 'labelAnchor: axis | inside | auto.' },
  invalid_span: { retryable: false, guidance: 'span: viewport | visible | candles | bar sayısı.' },
  missing_label: { retryable: false, guidance: 'note için label zorunlu.' },
  zone_needs_two_prices: { retryable: false, guidance: 'İki fiyat (from/to veya low/high) ver.' },
  needs_from_to_through: { retryable: false, guidance: 'channel için from, to, through noktaları gerekir.' },
  unsupported_kind: { retryable: false, guidance: 'allowed[] içindeki çizim türlerinden birini kullan.' },
  bar_out_of_range: { retryable: false, guidance: 'validRange içinde bar indeksi seç; barsAvailable telefonun serisidir.' },
  bad_bar: { retryable: false, guidance: 'bar tam sayı indeks olmalı (ISO tarih veya {time} kullan).' },
  degenerate_geometry: { retryable: false, guidance: 'Aynı bar ve fiyata düşen noktaları ayır.' },
  render_failed: { retryable: true, guidance: 'failures[] içindeki alanı düzelt; kör tekrar yapma.' },
  no_pattern: { retryable: false, guidance: 'Bu dilimde desen yok; sonuç boş olarak raporlanmalı.' },
  phone_offline: { retryable: true, guidance: 'Telefonda Borsam → Ayarlar → MCP Köprüsü → Bağlan.' },
  unauthorized: { retryable: false, guidance: 'MCP_TOKEN eksik/yanlış; READONLY_TOKEN yazma yapamaz.' },
  budget_exceeded: { retryable: true, guidance: 'retryAfterMs kadar bekle; tekrar denemeden önce sonucu kullan.' },
  agent_loop_detected: { retryable: false, stopRepeat: true, guidance: 'Aynı hatalı çağrı tekrarlandı. Argümanı değiştir ya da kullanıcıya durumu bildir.' },
  duplicate_call_suppressed: { retryable: false, guidance: 'Aynı çağrı az önce yapıldı; önceki sonucu kullan (meta.deduplicated).' },
  unknown_tool: { retryable: false, guidance: 'get_agent_contract ile araç listesini oku.' },
  pine_failed: { retryable: false, guidance: 'Hata mesajını okuyup kodu düzeltin; aynı kodu aynen tekrarlamayın.' },
  pine_busy: { retryable: true, guidance: 'Önceki Pine koşumu bitmedi; birkaç saniye bekleyip tekrar deneyin.' },
  signal_rule_invalid: { retryable: false, guidance: 'Kuralı variables/templates listesinden geçerli bir ifadeye çevirin.' },
  approval_required: { retryable: true, guidance: 'Kullanıcı onay kartını bekleyin; get_proposal_status ile korelasyonlu durumu sorgulayın.' },
  approval_unsupported: { retryable: false, stopRepeat: true, guidance: 'Telefon async approval kanalı desteklenmiyor; mutating komutu tekrar çalıştırmayın.' },
  proposal_not_found: { retryable: true, guidance: 'proposalId ve sessionId eşleşmesini kontrol edin.' },
  proposal_session_mismatch: { retryable: false, stopRepeat: true, guidance: 'Proposal başka bir oturuma ait; yeni command oluşturmayın.' },
  proposal_command_mismatch: { retryable: false, stopRepeat: true, guidance: 'Proposal commandId korelasyonu eşleşmiyor; sonucu kullanmayın.' },
  proposal_mutation_unconfirmed: { retryable: false, stopRepeat: true, guidance: 'Mutation Applied durumu doğrulanamadı; başarı veya rollback iddia etmeyin.' },
  proposal_invalid: { retryable: false, stopRepeat: true, guidance: 'Proposal zarfı geçersiz; get_proposal_status ile korelasyonu kontrol edin.' },
  proposal_rejected: { retryable: false, stopRepeat: true, guidance: 'Kullanıcı proposal’ı reddetti; kalıcı değişiklik uygulanmadı. Yeni bir command oluşturmadan tekrar etmeyin.' },
  proposal_cancelled: { retryable: false, stopRepeat: true, guidance: 'Proposal iptal edildi; kalıcı değişiklik uygulanmadı.' },
  proposal_expired: { retryable: false, stopRepeat: true, guidance: 'Proposal süresi doldu; kalıcı değişiklik uygulanmadı. Yeni onay isteyin.' },
  proposal_rolled_back: { retryable: false, stopRepeat: true, guidance: 'Transaction geri alındı; kalıcı değişiklik başarı olarak sayılmaz.' },
  internal_error: { retryable: true, guidance: 'Geçici hata; bir kez sonra tekrar dene.' },
};

export function errorContract(code, extra = {}) {
  const c = ERROR_CODES[code] ?? ERROR_CODES.internal_error;
  return {
    code: ERROR_CODES[code] ? code : 'internal_error',
    retryable: c.retryable,
    retryAfterMs: extra.retryAfterMs ?? (c.retryable ? 1_000 : 0),
    stopRepeat: Boolean(c.stopRepeat),
    guidance: c.guidance,
    ...extra,
  };
}

// ------------------------------------------------------------------ oturum defteri
const SESSIONS = new Map();

const stableValue = (v) => {
  if (Array.isArray(v)) return v.map(stableValue);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = stableValue(v[k]);
    return out;
  }
  return typeof v === 'number' && !Number.isFinite(v) ? String(v) : v;
};

/** Girdi parmak izi: aynı araç + aynı argüman = aynı iş. */
/** Defter anahtarı: 'BIST:THYAO' ≡ 'THYAO' (borsa öneki anahtara girmez). */
export const symbolKey = (s) => String(s ?? '').trim().toUpperCase().replace(/^[A-Z]+:/, '');
/**
 * Defter anahtarı: '15m'/'15dk' ≡ '15', '1h'/'1sa' ≡ '60', '4h' ≡ '240', '1D'/'G' ≡ 'D'.
 * TEK KAYNAK: shared/approval-contract.js → normalizeTimeframe. Uygulama tarafındaki
 * çizim kapsam anahtarı (canonicalScopeKey) de aynı sözlüğü kullanır; iki katman aynı
 * zaman dilimini aynı adla anmazsa S6 izolasyonu çalışmaz.
 * Denetim 2027-01-01 (W2): eski kopya saat kısaltmalarını dakika sanıyordu
 * ('1h' → '1'), bu da 1 dakikalık dilimle aynı defter anahtarına yazıyordu —
 * analysisSeen / drawsByTf / frameSeen kayıtları çarpışıyordu.
 */
export const timeframeKey = (tf) => {
  const t = String(tf ?? '').trim().toUpperCase();
  if (!t) return '';
  return normalizeTimeframe(t);
};
export function fingerprintOf(tool, args = {}) {
  const json = JSON.stringify(stableValue({ tool, args }));
  let h = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${tool}#${h.toString(16)}`;
}

function blankSession(key, now) {
  return {
    key,
    createdAt: now,
    lastAt: now,
    events: [],
    lastByPrint: new Map(),
    failures: new Map(),
    counts: {},
    spent: { read: 0, phone: 0, scan: 0, total: 0 },
    // Kayan pencere: kapanan pencerenin hâlâ süresi dolmamış payı burada durur.
    prevSpent: null,
    windowStart: now,
    cacheStats: { skippedOversized: 0, pruned: 0 },
    guardrails: { deduplicated: 0, loops: 0, budgetHits: 0 },
    symbols: {},
    drawings: { calls: 0, verified: 0, rendered: 0 },
    // v7.5.0: aynı karenin tekrar alınması (yeni kanıt yok) ve çizim öncesi analiz kontrolü.
    frames: new Map(),
    analysis: new Map(),
    drawsByTf: new Map(),
  };
}

function pruneSessions(now, limits) {
  for (const [key, s] of SESSIONS) {
    if (now - s.lastAt > limits.sessionTtlMs) SESSIONS.delete(key);
  }
  while (SESSIONS.size > limits.maxSessions) {
    const oldest = [...SESSIONS.entries()].sort((a, b) => a[1].lastAt - b[1].lastAt)[0];
    if (!oldest) break;
    SESSIONS.delete(oldest[0]);
  }
}

export function sessionOf(key = 'local', now = Date.now(), limits = AGENT_LIMITS) {
  let s = SESSIONS.get(key);
  if (!s) {
    pruneSessions(now, limits);
    s = blankSession(key, now);
    SESSIONS.set(key, s);
  }
  s.lastAt = now;
  return s;
}

export function resetAgentSessions() {
  SESSIONS.clear();
}

const WINDOW_MS = 60_000;
const windowWidth = (limits) => Number(limits?.windowMs) || WINDOW_MS;
/**
 * Bütçe penceresini ilerletir — KAYAN pencere (denetim W1).
 *
 * Eski davranış sabit pencereydi: sayaç 60 sn dolunca sıfırlanıyordu, bu yüzden
 * sınırın hemen öncesinde ve hemen sonrasında tam limit harcanabiliyor, 61 saniyede
 * belgelenen dakikalık bütçenin 2 katı iş yapılabiliyordu. Artık kapanan dakikanın,
 * içinde bulunulan 60 saniyelik geriye-dönük aralığa sarkan kısmı oransal olarak
 * devrolunur: herhangi bir 60 sn'lik aralıkta en fazla `limit` birim harcanır.
 */
const rollWindow = (s, now, limits = AGENT_LIMITS) => {
  const win = windowWidth(limits);
  if (now - s.windowStart < win) return;
  const closed = { ...s.spent };
  const windows = Math.floor((now - s.windowStart) / win);
  // Birden fazla dakika atlandıysa devreden payın süresi zaten dolmuştur.
  s.prevSpent = windows === 1 ? closed : null;
  s.windowStart += windows * win;
  s.spent = { read: 0, phone: 0, scan: 0, total: closed.total };
};

/**
 * Geriye-dönük 60 sn'lik aralıktaki etkin harcama.
 * now = windowStart + x ise önceki dakikanın (win - x) / win kadarı hâlâ geçerlidir.
 */
const effectiveSpend = (s, bucket, now, limits = AGENT_LIMITS) => {
  const win = windowWidth(limits);
  const carry = Number(s.prevSpent?.[bucket]) || 0;
  const overlap = 1 - Math.max(0, Math.min(1, (now - s.windowStart) / win));
  return (Number(s.spent[bucket]) || 0) + carry * overlap;
};

/**
 * Çağrıyı planlar: çalıştır / önceki sonucu kullan / döngüyü durdur / bütçeyi bekle.
 * @returns {{action:'proceed'|'reuse'|'loop'|'budget', ...}}
 */
export function planToolCall({
  sessionKey = 'local', tool, args = {}, mutating = false, cost = toolCost(tool),
  reusable = true, cooldownMs = null, now = Date.now(), limits = AGENT_LIMITS,
} = {}) {
  const s = sessionOf(sessionKey, now, limits);
  rollWindow(s, now, limits);
  const fp = fingerprintOf(tool, args);
  const prev = s.lastByPrint.get(fp);
  const fail = s.failures.get(fp);

  // 1) Aynı hatalı çağrı üst üste → döngü; ajanı durdur.
  if (fail && fail.count >= limits.failureLoopThreshold && now - fail.firstAt < limits.failureLoopWindowMs) {
    s.guardrails.loops += 1;
    return {
      action: 'loop',
      fingerprint: fp,
      attempts: fail.count,
      code: 'agent_loop_detected',
      retryAfterMs: Math.max(0, limits.failureLoopWindowMs - (now - fail.firstAt)),
    };
  }

  // 2) Aynı girdiyle taze başarılı sonuç → yeni iş yapma, sonucu paylaş.
  const reuseMs = Number.isFinite(cooldownMs) ? cooldownMs
    : mutating ? limits.mutationCooldownMs : limits.readReuseMs;
  if (reusable && prev && prev.ok && prev.result && now - prev.at < reuseMs) {
    s.guardrails.deduplicated += 1;
    return {
      action: 'reuse',
      fingerprint: fp,
      result: prev.result,
      ageMs: now - prev.at,
      reason: mutating ? 'mutation_cooldown' : 'recent_identical_call',
      code: 'duplicate_call_suppressed',
    };
  }

  // 3) Bütçe (geriye-dönük 1 dk'lık KAYAN pencere, maliyet birimi).
  const bucket = costBucket(tool, mutating);
  const limit = bucket === 'phone' ? limits.phoneCostPerMinute
    : bucket === 'scan' ? limits.scanCostPerMinute : limits.readCostPerMinute;
  const used = effectiveSpend(s, bucket, now, limits);
  if (used + cost > limit) {
    s.guardrails.budgetHits += 1;
    return {
      action: 'budget',
      fingerprint: fp,
      bucket,
      cost,
      // `used` yuvarlanmaz döner: çağıran zarfı kendi gösterimini hesaplar.
      used,
      usedRounded: Math.ceil(used),
      carried: Math.max(0, Math.round((used - (Number(s.spent[bucket]) || 0)) * 100) / 100),
      limit,
      windowMs: windowWidth(limits),
      retryAfterMs: Math.max(250, windowWidth(limits) - (now - s.windowStart)),
      code: 'budget_exceeded',
    };
  }
  s.spent[bucket] += cost;
  s.spent.total += cost;
  return { action: 'proceed', fingerprint: fp, bucket, cost, budget: budgetSnapshot(sessionKey, now, limits) };
}

/**
 * Bütçe görünümü (yanıtlarda meta.budget). `model:'sliding'` ve `carriedUsed`
 * alanları, kapalı dakikadan devreden payın görülebilmesi içindir (W1).
 */
export function budgetSnapshot(sessionKey = 'local', now = Date.now(), limits = AGENT_LIMITS) {
  const win = windowWidth(limits);
  const limitsView = {
    read: limits.readCostPerMinute, phone: limits.phoneCostPerMinute, scan: limits.scanCostPerMinute,
  };
  const s = SESSIONS.get(sessionKey);
  if (!s) {
    return {
      model: 'sliding',
      windowMs: win,
      limits: limitsView,
      used: { read: 0, phone: 0, scan: 0 },
      carriedUsed: { read: 0, phone: 0, scan: 0 },
      remaining: { ...limitsView },
      resetInMs: win,
    };
  }
  rollWindow(s, now, limits);
  const eff = {
    read: effectiveSpend(s, 'read', now, limits),
    phone: effectiveSpend(s, 'phone', now, limits),
    scan: effectiveSpend(s, 'scan', now, limits),
  };
  const carried = {
    read: Math.max(0, Math.round((eff.read - (Number(s.spent.read) || 0)) * 100) / 100),
    phone: Math.max(0, Math.round((eff.phone - (Number(s.spent.phone) || 0)) * 100) / 100),
    scan: Math.max(0, Math.round((eff.scan - (Number(s.spent.scan) || 0)) * 100) / 100),
  };
  return {
    model: 'sliding',
    windowMs: win,
    limits: limitsView,
    // Yuvarlanmış gösterim: kesirli devreden pay ajana "0.4 birim" gibi görünmesin.
    used: {
      read: Math.ceil(eff.read), phone: Math.ceil(eff.phone), scan: Math.ceil(eff.scan),
    },
    carriedUsed: carried,
    remaining: {
      read: Math.max(0, limits.readCostPerMinute - Math.ceil(eff.read)),
      phone: Math.max(0, limits.phoneCostPerMinute - Math.ceil(eff.phone)),
      scan: Math.max(0, limits.scanCostPerMinute - Math.ceil(eff.scan)),
    },
    resetInMs: Math.max(0, win - (now - s.windowStart)),
  };
}

/** Çağrı sonucunu deftere yaz (denetim izi + döngü sayacı). */
export function recordToolCall({
  sessionKey = 'local', tool, args = {}, startedAt = Date.now(), endedAt = Date.now(),
  ok = true, code = null, verified = null, rendered = null, symbol = null, cost = toolCost(tool),
  timeframe = null, frameHash = null,
}) {
  const s = sessionOf(sessionKey, endedAt);
  const fp = fingerprintOf(tool, args);
  s.counts[tool] = (s.counts[tool] ?? 0) + 1;
  if (symbol) s.symbols[symbol] = (s.symbols[symbol] ?? 0) + 1;
  if (symbol && timeframe && ANALYSIS_TOOLS.has(tool)) s.analysis.set(`${symbolKey(symbol)}|${timeframeKey(timeframe)}`, endedAt);
  if (frameHash && ok) s.frames.set(`${symbolKey(symbol) || '-'}|${timeframeKey(timeframe) || '-'}|${frameHash}`, endedAt);
  if ((tool === 'draw_layer' || tool === 'draw_custom_sketch') && symbol && timeframe) {
    const scope = `${symbolKey(symbol)}|${timeframeKey(timeframe)}`;
    const cur = s.drawsByTf.get(scope) ?? { calls: 0, verified: 0, rendered: 0, lastAt: 0 };
    cur.calls += 1;
    cur.lastAt = endedAt;
    if (verified === true) cur.verified += 1;
    if (Number.isFinite(Number(rendered))) cur.rendered += Number(rendered);
    s.drawsByTf.set(scope, cur);
  }
  if (tool === 'draw_layer' || tool === 'draw_custom_sketch') {
    s.drawings.calls += 1;
    if (verified === true) s.drawings.verified += 1;
    if (Number.isFinite(Number(rendered))) s.drawings.rendered += Number(rendered);
  }
  const fail = s.failures.get(fp);
  if (ok) s.failures.delete(fp);
  else {
    const fresh = !fail || endedAt - fail.firstAt > AGENT_LIMITS.failureLoopWindowMs;
    s.failures.set(fp, {
      count: fresh ? 1 : fail.count + 1,
      firstAt: fresh ? endedAt : fail.firstAt,
      lastAt: endedAt,
      tool,
      code,
    });
  }
  const entry = {
    at: new Date(endedAt).toISOString(), tool, ok, code,
    ms: Math.max(0, endedAt - startedAt), cost,
    ...(verified != null ? { verified } : {}),
    ...(symbol ? { symbol } : {}),
  };
  s.events.unshift(entry);
  if (s.events.length > AGENT_LIMITS.maxEvents) s.events.length = AGENT_LIMITS.maxEvents;
  if (s.lastByPrint.size > AGENT_LIMITS.maxCachedResults || s.cacheStats) {
    // Adet tavanı + TTL birlikte burada uygulanır (bkz. pruneResultCache, W7).
    pruneResultCache(s, endedAt);
  }
  // Sonuç önbelleği yalnız başarılı çağrılarda tutulur (bkz. planToolCall.reuse).
  return entry;
}

/** v7.5.0: bu oturumda sembol+zaman dilimi için analiz çağrıldı mı? (çizim öncesi kaynak kontrolü) */
export function analysisSeen({ sessionKey = 'local', symbol = null, timeframe = null, now = Date.now(), maxAgeMs = 30 * 60_000 } = {}) {
  const s = SESSIONS.get(sessionKey);
  if (!s || !symbol || !timeframe) return false;
  const at = s.analysis.get(`${symbolKey(symbol)}|${timeframeKey(timeframe)}`);
  return Boolean(at && now - at <= maxAgeMs);
}

/** v7.5.0: aynı kare daha önce alındı mı? (tekrar = yeni kanıt yok) */
export function frameSeen({ sessionKey = 'local', frameHash = null, symbol = null, timeframe = null, now = Date.now(), maxAgeMs = 30 * 60_000 } = {}) {
  const s = SESSIONS.get(sessionKey);
  if (!s || !frameHash) return false;
  const keyed = s.frames.get(`${symbolKey(symbol) || '-'}|${timeframeKey(timeframe) || '-'}|${frameHash}`);
  const legacy = s.frames.get(String(frameHash));
  const at = keyed ?? legacy;
  return Boolean(at && now - at <= maxAgeMs);
}

/**
 * v7.5.0 (S6): bu sembol+zaman dilimi için oturumda kaç çizim doğrulandı? Başka TF'ler sayılmaz.
 * `extra` ile bitmekte olan çağrı da sayıya katılır (aksi halde ilk çizim hep 0 görünür).
 */
export function tfScopeOf({ sessionKey = 'local', symbol = null, timeframe = null, extra = null } = {}) {
  const s = SESSIONS.get(sessionKey);
  const key = symbol && timeframe ? `${symbolKey(symbol)}|${timeframeKey(timeframe)}` : null;
  const prev = s && key ? s.drawsByTf.get(key) : null;
  const base = prev ?? { calls: 0, verified: 0, rendered: 0, lastAt: 0 };
  const add = extra && typeof extra === 'object' ? extra : null;
  const calls = base.calls + (add?.calls ?? 0);
  const verified = base.verified + (add?.verified === true ? 1 : 0);
  const rendered = base.rendered + (Number.isFinite(Number(add?.rendered)) ? Number(add.rendered) : 0);
  const lastAt = add ? Date.now() : base.lastAt;
  return {
    scope: key,
    calls,
    verified,
    rendered,
    lastAt: lastAt ? new Date(lastAt).toISOString() : null,
    // Dürüstlük: sayı bu çağrıyı içeriyor mu?
    basis: add ? 'includes_this_call' : 'ledger_only',
    ...(add ? { thisCall: { verified: add.verified === true, rendered: Number(add.rendered) || 0 } } : {}),
  };
}

/** Başarılı sonucu "tekrar çalıştırma" önbelleğine koy. */
/** Zarfın yaklaşık bayt boyutu (metin + görsel yükleri). */
export function resultBytes(result) {
  let n = 0;
  for (const item of result?.content ?? []) {
    if (typeof item?.text === 'string') n += item.text.length;
    if (typeof item?.data === 'string') n += item.data.length;
  }
  return n;
}

/**
 * Önbellek budaması (denetim W7).
 * Eski davranış: yalnız adet tavanı (240) ve hiç TTL yoktu — 2500 barlık mum zarfları
 * oturum boyunca isolate belleğinde kalıyordu (240 kayıt × 300 oturum).
 * TTL, dedupe pencerelerinin en büyüğünden (drawCooldownMs) geniş değildir:
 * süresi dolan kayıt zaten yeniden kullanılamaz, sadece yer kaplardı.
 */
export function pruneResultCache(s, now = Date.now(), limits = AGENT_LIMITS) {
  const ttl = Number(limits?.cacheTtlMs) || 5 * 60_000;
  let dropped = 0;
  for (const [key, entry] of s.lastByPrint) {
    if (now - (entry?.at ?? 0) > ttl) {
      s.lastByPrint.delete(key);
      dropped += 1;
    }
  }
  while (s.lastByPrint.size > (Number(limits?.maxCachedResults) || 240)) {
    s.lastByPrint.delete(s.lastByPrint.keys().next().value);
    dropped += 1;
  }
  if (dropped && s.cacheStats) s.cacheStats.pruned += dropped;
  return dropped;
}

/** @returns {boolean} sonuç önbelleğe alındı mı (devasa zarflar alınmaz). */
export function rememberResult({
  sessionKey = 'local', tool, args = {}, result, at = Date.now(), limits = AGENT_LIMITS,
}) {
  if (!result) return false;
  const s = sessionOf(sessionKey, at);
  const maxBytes = Number(limits?.maxCachedBytesPerResult) || 220_000;
  const bytes = resultBytes(result);
  if (bytes > maxBytes) {
    // Yeniden çalıştırmak, 300 oturum × 240 devasa zarf tutmaktan daha ucuzdur.
    // Bu kayıt dedupe edilmez; digest'te sayaç olarak görünür.
    if (s.cacheStats) s.cacheStats.skippedOversized += 1;
    pruneResultCache(s, at, limits);
    return false;
  }
  s.lastByPrint.set(fingerprintOf(tool, args), { at, ok: true, result, bytes });
  pruneResultCache(s, at, limits);
  return true;
}

/** Önbellek durumu (digest + hata ayıklama). */
export function cacheStatsOf(sessionKey = 'local', now = Date.now(), limits = AGENT_LIMITS) {
  const s = SESSIONS.get(sessionKey);
  if (!s) return { entries: 0, bytes: 0, ttlMs: limits.cacheTtlMs, maxBytesPerResult: limits.maxCachedBytesPerResult, skippedOversized: 0, pruned: 0 };
  let bytes = 0;
  for (const entry of s.lastByPrint.values()) bytes += entry?.bytes ?? 0;
  return {
    entries: s.lastByPrint.size,
    bytes,
    ttlMs: limits.cacheTtlMs,
    maxBytesPerResult: limits.maxCachedBytesPerResult,
    skippedOversized: s.cacheStats?.skippedOversized ?? 0,
    pruned: s.cacheStats?.pruned ?? 0,
  };
}


/** Oturum özeti: ajanın ne yaptığını kullanıcıya ve kendisine şeffaf gösterir. */
export function sessionDigest(sessionKey = 'local', { now = Date.now(), limits = AGENT_LIMITS } = {}) {
  const s = SESSIONS.get(sessionKey) ?? blankSession(sessionKey, now);
  const byTool = Object.entries(s.counts).sort((a, b) => b[1] - a[1]).map(([tool, calls]) => ({ tool, calls }));
  const failures = [...s.failures.values()]
    .filter((f) => now - f.lastAt < limits.failureLoopWindowMs)
    .map((f) => ({ tool: f.tool, code: f.code ?? null, attempts: f.count, lastAt: new Date(f.lastAt).toISOString() }));
  const repeated = byTool.filter((t) => t.calls >= 4).map((t) => t.tool);
  const suggestions = [];
  if (s.guardrails.loops) suggestions.push('Döngü koruması devreye girdi: aynı hatalı çağrıyı tekrarlamayın, argümanı düzeltin.');
  if (s.guardrails.deduplicated) suggestions.push('Tekrarlanan çağrılar önceki sonuçla yanıtlandı; meta.deduplicated alanına bakın.');
  if (s.guardrails.budgetHits) suggestions.push('Dakikalık bütçe aşıldı; retryAfterMs kadar bekleyin.');
  if (repeated.includes('get_full_analysis')) suggestions.push('get_full_analysis tek çağrıda skor+seviye+desen döndürür; tekrar çağırmak gerekmez.');
  if (repeated.includes('scan_bist')) suggestions.push('scan_bist pahalıdır; sonucu 1 dakika içinde yeniden kullanın.');
  if (s.cacheStats?.skippedOversized) {
    suggestions.push(`${s.cacheStats.skippedOversized} çağrı yanıtı çok büyük olduğu için önbelleğe alınmadı: aynı çağrı tekrarlanırsa yeniden çalışır, gereksiz yere yinelemeyin.`);
  }
  return {
    sessionId: sessionKey,
    contractVersion: CONTRACT_VERSION,
    // v7.5.1: defter Worker isolate belleğinde tutulur; istekler başka isolate'e düşerse
    // sayaçlar sıfırdan başlar. Bunu saklamak yerine yanıtta söylüyoruz (S5 dürüstlük).
    ledger: {
      scope: 'worker_isolate',
      persistent: false,
      events: s.events.length,
      note: 'Bu sayaçlar yalnız bu Worker isolate inde tutulur; boş görünmesi "hiç çağrı yapılmadı" demek DEĞİLDİR. Kalıcı denetim için Mcp-Session-Id başlığını koruyun.',
    },
    startedAt: new Date(s.createdAt).toISOString(),
    lastActivityAt: new Date(s.lastAt).toISOString(),
    calls: s.events.length,
    totalCost: s.spent.total,
    byTool,
    failures,
    drawings: { ...s.drawings },
    drawingsByTf: [...s.drawsByTf.entries()].map(([scope, v]) => ({ scope, ...v, lastAt: v.lastAt ? new Date(v.lastAt).toISOString() : null })),
    guardrails: { ...s.guardrails },
    budget: budgetSnapshot(sessionKey, now, limits),
    // Denetim W7: önbellek büyüklüğü ve devasa zarf sayıları ajana görünür.
    cache: cacheStatsOf(sessionKey, now, limits),
    symbols: { ...s.symbols },
    recent: s.events.slice(0, 20),
    suggestions,
  };
}

// ------------------------------------------------------------------ şeffaflık bloğu
/**
 * Her yanıtta sayıların kaynağını, gecikmeyi ve "tavsiye verilmedi" bilgisini taşır.
 * Ajan bu bloğu kullanıcıya aktararak uydurma sayı üretmediğini kanıtlar.
 */
export function transparencyOf({ payload = {}, tool = null } = {}) {
  const meta = payload?.meta ?? {};
  const facts = payload?.facts ?? {};
  const symbol = payload?.symbol ?? payload?.id ?? meta?.symbol ?? null;
  const timeframe = payload?.timeframe ?? meta?.timeframe ?? null;
  const asOf = meta?.asOf ?? payload?.asOf ?? null;
  const bars = meta?.barsAvailable ?? payload?.barsAvailable ?? meta?.indicatorBars ?? null;
  return {
    numbersFrom: 'tool_output',
    adviceGiven: false,
    disclaimer: 'Yatırım tavsiyesi değildir. Veriler gecikmeli olabilir.',
    delayed: meta?.delayed ?? payload?.delayed ?? null,
    dataQuality: meta?.dataQuality ?? payload?.dataQuality ?? null,
    scoringProfile: meta?.scoringProfile ?? payload?.scoringProfile ?? null,
    source: meta?.source ?? null,
    evidence: {
      tool,
      symbol,
      timeframe,
      asOf,
      barsUsed: bars,
      ...(facts?.ema?.ema50 != null ? { ema50: facts.ema.ema50 } : {}),
      ...(payload?.scorecard?.score != null ? { score: payload.scorecard.score } : {}),
    },
  };
}

// ------------------------------------------------------------------ makine-okur sözleşme
/** get_agent_contract aracı, borsam://contract resource'u ve /contract.json aynı gövdeyi paylaşır. */
export function agentContract({ tools = [], origin = '' } = {}) {
  return {
    ok: true,
    service: 'borsam-mcp',
    contractVersion: CONTRACT_VERSION,
    purpose: 'BIST ve emtia/döviz teknik analizini ajanlara kanıtlı, tekrarsız ve tavsiyesiz biçimde sunmak.',
    baseUrl: origin || null,
    protocol: {
      transport: 'Streamable HTTP (POST /mcp, JSON-RPC 2.0)',
      supportedVersions: ['2025-06-18', '2025-03-26', '2024-11-05'],
      structuredContent: 'Her tools/call sonucu content[0].text içinde zarfı ve structuredContent içinde aynı nesneyi taşır.',
      envelope: { required: ['ok', 'data', 'meta', 'warnings', 'error'], errorInfo: Object.keys(ERROR_CODES) },
    },
    rules: {
      noFabrication: 'Her sayı araç çıktısından gelmeli; meta.transparency.evidence alanı kaynağı gösterir.',
      noAdvice: 'Araçlar al/sat/tut tavsiyesi üretmez; plan çizimleri illustrative:true ile işaretlidir.',
      noRepeat: `Aynı araç+girdi ${AGENT_LIMITS.readReuseMs} ms içinde tekrar çağrılırsa yeniden çalıştırılmaz (meta.deduplicated).`,
      noLoop: `Aynı hatalı çağrı ${AGENT_LIMITS.failureLoopThreshold} kez tekrarlanırsa agent_loop_detected + stopRepeat:true döner.`,
      budgets: {
        model: 'sliding_60s',
        perMinute: {
          read: AGENT_LIMITS.readCostPerMinute,
          phone: AGENT_LIMITS.phoneCostPerMinute,
          scan: AGENT_LIMITS.scanCostPerMinute,
        },
        note: 'Pencere KAYANDIR (60 sn geriye-dönük): kapalı dakikanın sarkan payı devralınır, bu yüzden sınır etrafında iki katı harcama yapılamaz. meta.budget kalan bütçeyi, meta.budget.carriedUsed devreden payı gösterir; budget_exceeded + retryAfterMs beklenmeli.',
      },
      resultCache: `Başarılı yanıtlar ${AGENT_LIMITS.readReuseMs} ms (telefon komutları ${AGENT_LIMITS.mutationCooldownMs} ms, çizimler ${AGENT_LIMITS.drawCooldownMs} ms) yeniden kullanılır. ${AGENT_LIMITS.maxCachedBytesPerResult} baytı aşan devasa zarflar önbelleğe ALINMAZ (tekrarı yeniden çalışır); kayıt ${AGENT_LIMITS.cacheTtlMs} ms içinde düşer. get_session_digest → cache alanı durumu raporlar.`,
      phone: 'Telefon araçları yalnız tam yetkili MCP_TOKEN ve bağlı cihazla çalışır; önce get_phone_status çağır.',
      verification: 'Çizimlerde ok = rendered > 0. verified YALNIZCA "nesne ekrana çizildi" demektir; seviyenin doğruluğunu ölçmez.',
      presentation: 'draw_layer / draw_custom_sketch / capture_chart_image sunum araçlarıdır (authority: presentation_only). Sayısal iddia taşımazlar; her yanıtta meta.claim.cannotSay listesi vardır.',
      renderStatus: 'Çizim yanıtları render.status taşır: complete (hepsi göründü) | rendered (hepsi ekranda, tek tek doğrulanmadı) | partial (bir kısmı) | empty (hiçbiri) | cached (önbellekten; yeni çizim yapılmadı). partial/empty/cached iken "tamamı çizildi" denmez (S2/S7).',
      newDraw: 'meta.newDraw:true yalnız gerçekten yeni bir çizim yapıldığında; önbellekten gelen yanıtta false. "Yeniden çizdim" demek için true olmalı.',
      ledgerScope: 'Oturum defteri (çağrı sayısı, bütçe, dedupe) Worker isolate belleğindedir: ledger.persistent:false. Boş digest "hiç çağrı yapılmadı" demek değildir (S5).',
      citation: 'Analiz sayıları aktarılırken sembol + zaman dilimi + asOf birlikte söylenir (meta.claim.citation). asOf yoksa iddia "zamansız" sayılır ve uyarı üretilir.',
      timeframeIsolation: 'Çizimler sembol + zaman dilimine özeldir (S6). 15dk çizimi D grafiği için kanıt sayılmaz; TF değişince çizim yeniden yapılmalı ve yeniden doğrulanmalıdır. meta.evidence.scope alanı hangi kapsama ait olduğunu söyler.',
      trustProtocol: 'TRUST_PROTOCOL aşağıdadır: 6 adımlı güven sistemi. Çizimi kanıt saymak, ekran görüntüsünü doğrulama saymak protokole aykırıdır.',
    },
    trustProtocol: TRUST_PROTOCOL,
    workflow: [
      'search_assets ile sembolü doğrula.',
      'Sayı gerekiyorsa analiz aracı çağır (S1): çizim/ekran görüntüsünden sayı üretme.',
      'get_quote + get_candles ile sayıları al (aynı seriden).',
      'get_full_analysis ya da get_scorecard ile yorumla; seviye için get_support_resistance.',
      'Gerekirse scan_bist ile adayları süz (dakikada 1-2 tarama yeterli).',
      'Telefon bağlıysa get_phone_status → open_asset → draw_layer / draw_custom_sketch → capture_chart_image (bu üçlü sunumdur: S2/S3).',
      'Bitince get_session_digest ile ne yaptığını özetle; tekrar eden çağrı varsa bırak.',
    ],
    doNot: [
      'Fiyat, RSI, hacim veya seviye uydurma.',
      'Aynı başarısız çağrıyı argümanı değiştirmeden tekrarlama.',
      'Telefon bağlı değilken çizim/ekran görüntüsü aracı çağırma.',
      'Sayıları "kesin" diye sunma; delayed ve asOf alanlarını aktar.',
      'Yatırım tavsiyesi/kazanç teminatı ifadesi kullanma.',
      'Çizimi ya da ekran görüntüsünü "doğrulama/teyit" diye sunma; yalnızca "çizildi/göründü" de (S2).',
      'Aynı kareyi tekrar alıp "yeniden onayladım" deme: redundant kare yeni kanıt değildir (S3).',
    ],
    tools: (tools.length ? tools : Object.keys(TOOL_CONTRACT).map((name) => ({ name }))).map((t) => ({
      name: t.name,
      title: TOOL_CONTRACT[t.name]?.title ?? t.name,
      cost: toolCost(t.name),
      bucket: costBucket(t.name, Boolean(t.mutating)),
      annotations: annotationsFor(t),
    })),
    errorCodes: Object.entries(ERROR_CODES).map(([code, v]) => ({
      code, retryable: v.retryable, stopRepeat: Boolean(v.stopRepeat), guidance: v.guidance,
    })),
    disclaimer: 'Borsam teknik analiz aracıdır; yatırım tavsiyesi değildir.',
  };
}
