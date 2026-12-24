// AI ajanları için kendinden açıklamalı HTTP kullanım kılavuzları (/llms.txt, /llms-full.txt, /guide, /openapi.json).
export function buildLlmsTxt(origin) {
  const base = origin || 'https://borsam-mcp.workers.dev';
  return `# Borsam v7 Hibrit MCP Sistemi
> BIST 30/50 tarama, 630+ hisse/altın/döviz verisi, teknik analiz (destek/direnç, FVG, order block, formasyon, Fibonacci, piyasa yapısı YT/YD/AT/AD, 0–100 skor) ve telefon split-screen canlı grafik çizimi/ekran görüntüsü.

## Hızlı Giriş
- MCP Streamable HTTP: POST ${base}/mcp (JSON-RPC 2.0, Authorization: Bearer <TOKEN>)
- REST API: ${base}/api/* (Authorization: Bearer <TOKEN>)
- Tam Kılavuz (Markdown): GET ${base}/llms-full.txt
- Görsel HTML Kılavuz: GET ${base}/guide
- OpenAPI 3.1 Şeması: GET ${base}/openapi.json
- Sağlık & Telefon Durumu: GET ${base}/health

## Çalışma Mantığı
1. **Bulut araçları (7/24 — telefon kapalı olsa da çalışır):** search_assets, get_market_status, get_quote, get_candles, get_full_analysis, get_scorecard, get_support_resistance, get_structure, get_fvg, get_order_blocks, get_patterns, get_fibonacci, get_trendlines, scan_bist.
2. **Telefon araçları (Borsam APK bağlı ve açık / split screen iken):** get_phone_status, open_asset, draw_layer, draw_custom_sketch, clear_drawings, capture_chart_image, get_watchlist, toggle_watchlist, manage_alerts.
3. Yatırım tavsiyesi değildir; veriler Yahoo Finance kaynaklı gecikmeli verilerdir.

## İstemci Uyumluluğu (Önemli)
- **Cloudflare 1010 istisnası (D5):** Browser Integrity Check, Python \`urllib\` gibi varsayılan UA gönderen istemcileri \`HTTP 403 / error_code 1010 (browser_signature_banned)\` ile engelleyebilir. Geçici çözüm: \`User-Agent: curl/8.5.0\` veya uygulama adınızı içeren açık bir UA. Kalıcı çözüm: Cloudflare dashboard → Security → WAF → Custom Rules / Browser Integrity Check ayarında \`(http.request.uri.path eq "/mcp" or starts_with(http.request.uri.path, "/api/"))\` için BIC/Managed Challenge muafiyeti (Skip) kuralı tanımlayın; Worker'a ulaşmadan oluştuğu için JSON-RPC zarfına dönüşmez.
- **Kimlik doğrulama (D3/D4):** \`GET /health\` yapılandırma yoksa \`HTTP 503 {ok:false, configured:false, reason:"MCP_TOKEN missing"}\` döner. Yetkisiz \`/mcp\` isteği \`HTTP 401\` + \`WWW-Authenticate: Bearer realm="borsam"\` + JSON-RPC \`-32001\` döner.
- Her istekte \`Authorization: Bearer <TOKEN>\` ve \`Accept: application/json, text/event-stream\` gönderin; \`initialize\` sonrası \`notifications/initialized\` (id'siz) göndermek önerilir.
- **Ortak zarf (D1):** Tüm araçlar ( \`get_quote\` dahil ) \`ok\`, \`data\`, \`meta\` (\`asOf\`, \`fetchedAt\`, \`delayed\`, \`timezone\`, \`source\`, \`scoringProfile\`), \`warnings\`, \`error\` döner. \`asOf\` son KAPANMIŞ barın kapanış anıdır; \`sessionOpen\`, \`sessionClose\`, \`lastBarClosedAt\` de meta içindedir (C2).
- **Veri kalitesi (C1/C3):** \`volume=0\` ve \`O=H=L=C\` yer tutucu barlar gösterge/hacim/skora girmez; meta \`syntheticBarsExcluded\`, \`cleanTailApplied\` taşır. Endekslerde hacim yoksa skorun \`Hacim / Oynaklık\` bileşeni \`null\`, \`dataQuality:"volume_missing"\` olur ve kalan bileşenler yeniden normalize edilir; etiket \`(hacim verisi yok)\` ekler.
- **Skor ve Bollinger (B2–B4):** Her skor bileşeni \`[0, max]\` ile sınırlıdır; negatif trend ayrı \`penalty\` olarak raporlanır. \`degisim.mum1\` son kapalı mumun \`degisimYuzde\` ve \`performans.gunluk\` ile aynıdır (\`base:"prevClose"\`, \`barClosedAt\`). Bollinger \`durum\`: konum ≥0.80 \`üst banda yakın\`, 0.60–0.80 \`üst yarı\`, 0.40–0.60 \`orta\`, 0.20–0.40 \`alt yarı\`, ≤0.20 \`alt banda yakın\`.
- **Tutarlı veri (B1):** \`get_full_analysis\`, \`get_scorecard\`, \`get_support_resistance\` ve \`scan_bist\` aynı kapanmış, temizlenmiş 220 mum serisini ve tek zone motorunu (\`supportResistance\`) kullanır; \`zonesFrom\`, \`barsUsed\`, \`asOf\` döner.
- **Render teyidi (A1/D2/D6/D7):** Tüm telefon çizim araçları \`{ok, symbol, timeframe, drawn, rendered, warnings}\` döner. Desen bulunamazsa \`{ok:true, drawn:0, reason:"no_pattern"}\` veya \`skipped\`, gerçek çizim hatasıysa \`isError:true\` + \`render_failed\` (\`failedIndex\`, \`reason:"unsupported_kind|bad_bar|out_of_range"\`, \`field\`, \`processed\`, \`skipped\`) döner. Piksel doğrulaması için \`capture_chart_image\` kullanılır; kare metası hem \`content[1]\` hem \`_meta\` içinde \`capturedAt\`, \`frameHash\`, \`deviceClock\`, \`chartClock\`, \`stale\` taşır (\`stale\` = saatin 5 sn sapması veya grafik saatinin 2 bardan eskisi).
- **Özel çizim (A2/E3/E4):** Desteklenen türler \`zone, line, level, arrow, note, path, channel, fib, scenario\`. \`arrow\` için \`points:[{bar,price},{bar,price}]\`, \`color\`, \`dashed\`, \`labelPosition:"start|mid|end"\`, \`probability:0.25\` → etiket \`"%25"\`. Renk \`"#rrggbb"\` veya \`semantic:"bull"|"bear"|"neutral"\`; verilmezse otomatik kural: bölge fiyatın üstündeyse \`bear\` (kırmızı), altındaysa \`bull\` (yeşil), diğerleri \`neutral\` (mavi). \`bar\` yüklenen serideki **mutlak indeks** (0 = en eski bar, N-1 = son bar); \`barsBack\`/\`barsForward\` ile son bardan göreli (\`bar = N-1-barsBack+rel\`) verilebilir. Aralık dışı indeks \`render_failed\` + \`reason:"out_of_range"\` üretir.
- **Katman filtreleri ve birleştirme (E1/E2):** \`draw_layer\` \`minTouches\`, \`exclude\` (ör. \`["fibonacci"]\`), \`maxDistancePct\` kabul eder. ≥%70 örtüşen bölgeler tek kutuda birleştirilir ve etiketi \`"FVG+OB 11.735–11.962"\` biçiminde birleşir; trend çizgisi kanal sınırıyla aynıysa çift çizilmez.
- **Temiz ön ayar:** \`draw_layer({"layer":"clean"})\` → \`destek + bosluk + orderblock + fibonacci\` katmanlarını tek seferde çizer; \`clipToViewport: true\` (varsayılan) eksen patlamasını önler.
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

## Sade REST Uçları (Token ile)
- GET ${base}/api/search?q=THYAO
- GET ${base}/api/status
- GET ${base}/api/quote/THYAO
- GET ${base}/api/candles/THYAO?tf=D&limit=80
- GET ${base}/api/analyze/THYAO?tf=D
- GET ${base}/api/scan/bist30?preset=oversold&minScore=50&limit=10
- POST ${base}/api/phone/command  body: {"method":"draw_layer","params":{"layer":"destek","symbol":"THYAO"}}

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
1. **Tam Hisse Analizi:** \`get_full_analysis\` -> \`get_phone_status\` -> (ön plandaysa) \`open_asset\` -> \`draw_layer\` ("clean" veya "destek", "yapi", "bosluk") -> \`capture_chart_image\` -> Türkçe yorum.
2. **BIST Fırsat Taraması:** \`scan_bist(universe="bist50", preset="all")\` -> RSI/hacim/skor kombinasyonu -> en iyi 5 adayın \`get_full_analysis\` detayı -> gerekçe, destek/direnç, risk notu.
`;
}

export function buildOpenApi(origin) {
  const base = origin || 'https://borsam-mcp.workers.dev';
  return {
    openapi: '3.1.0',
    info: {
      title: 'Borsam v7 Hybrid MCP & REST API',
      version: '7.1.0',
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
      '/health': { get: { summary: 'Sağlık ve telefon bağlantı durumu', security: [], responses: { 200: { description: 'OK' } } } },
      '/llms.txt': { get: { summary: 'AI ajanlar için kısa giriş kılavuzu', security: [], responses: { 200: { description: 'text/plain' } } } },
      '/llms-full.txt': { get: { summary: 'AI ajanlar için tam kılavuz', security: [], responses: { 200: { description: 'text/markdown' } } } },
      '/mcp': { post: { summary: 'MCP Streamable HTTP JSON-RPC 2.0 uç noktası', responses: { 200: { description: 'JSON-RPC yanıtı' } } } },
      '/api/search': { get: { summary: '630+ varlıkta arama', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Sonuç listesi' } } } },
      '/api/status': { get: { summary: 'BIST seans + telefon durumu', responses: { 200: { description: 'Durum JSON' } } } },
      '/api/quote/{code}': { get: { summary: 'Anlık gecikmeli fiyat', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Fiyat JSON' } } } },
      '/api/candles/{code}': { get: { summary: 'OHLCV mumlar', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }, { name: 'tf', in: 'query', schema: { type: 'string', default: 'D' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 80 } }], responses: { 200: { description: 'Mum listesi' } } } },
      '/api/analyze/{code}': { get: { summary: 'Tam teknik analiz', parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }, { name: 'tf', in: 'query', schema: { type: 'string', default: 'D' } }], responses: { 200: { description: 'Analiz JSON' } } } },
      '/api/scan/{universe}': { get: { summary: 'BIST 30 / BIST 50 tarayıcı', parameters: [{ name: 'universe', in: 'path', required: true, schema: { type: 'string', enum: ['bist30', 'bist50'] } }, { name: 'preset', in: 'query', schema: { type: 'string', default: 'all' } }], responses: { 200: { description: 'Tarama JSON' } } } },
      '/api/phone/command': { post: { summary: 'Bağlı telefona canlı komut gönder', responses: { 200: { description: 'Komut sonucu' } } } },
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
<h1>Borsam v7 Hibrit MCP Sistemi</h1>
<p class="sub">Bulut 7/24 Teknik Analiz + BIST 30/50 Tarama + Android Telefon Canlı Grafik Köprüsü</p>
<div class="card"><span class="pill">HIZLI LİNKLER</span>
<p><a href="/health">/health</a> · <a href="/llms.txt">/llms.txt</a> · <a href="/llms-full.txt">/llms-full.txt</a> · <a href="/openapi.json">/openapi.json</a></p>
<p>MCP Ucu: <code>POST ${esc(base)}/mcp</code><br>Telefon Köprüsü: <code>wss://${esc(base.replace(/^https?:\/\//, ''))}/ws/phone</code></p></div>
<div class="card"><h2>Claude / Cursor / MCP İstemci Ayarı</h2>
<pre>${esc(JSON.stringify({ mcpServers: { borsam: { type: 'http', url: `${base}/mcp`, headers: { Authorization: 'Bearer <MCP_TOKEN>' } } } }, null, 2))}</pre></div>
<div class="card"><h2>Tam Kılavuz (Markdown)</h2><pre>${esc(buildLlmsFull(base))}</pre></div>
<p class="sub">Veriler Yahoo Finance kaynaklı gecikmeli verilerdir. Yatırım tavsiyesi değildir.</p>
</body></html>`;
}
