// Borsam v7 Cloudflare Worker Giriş Noktası.
// Açık: /health, /llms.txt, /llms-full.txt, /guide, /openapi.json
// Korumalı (Bearer Token): POST /mcp, /api/*, WSS /ws/phone
import { PhoneRelay } from './relay-do.js';
import { handleMcpJsonRpc, runTool, MCP_TOOLS } from './mcp.js';
import { AGENT_LIMITS, CONTRACT_VERSION, agentContract } from './lib/agent.js';
import { buildLlmsTxt, buildLlmsFull, buildGuideHtml, buildOpenApi, buildSkillMd } from './guide.js';
import { findAsset, ONS_GRAM } from './lib/assets.js';
import { bistStatus } from './lib/market-status.js';
import { versionInfo, CHANGELOG, WORKER_VERSION, APP_VERSION, APP_BUILD, SCHEMA_VERSION } from './lib/version.js';
import { userBlobError } from './lib/user-state.js';

export { PhoneRelay };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, MCP-Protocol-Version',
};

const withCors = (res) => {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
};

const json = (data, status = 200) => withCors(Response.json(data, { status }));

/** Sabit uzunlukta SHA-256 özetleri üzerinde sabit zamanlı karşılaştırma (uzunluk sızıntısı yok). */
async function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a ?? ''))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b ?? ''))),
  ]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** İstekten token rolünü çıkarır: 'full' | 'readonly' | null */
async function authRole(request, env, allowQueryToken = false) {
  const fullTok = env?.MCP_TOKEN;
  const roTok = env?.READONLY_TOKEN;
  if (!fullTok && !roTok) return null; // Token tanımlanmadan erişim kapalı (güvenli varsayılan)

  const hdr = request.headers.get('Authorization') || '';
  let tok = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
  if (!tok && allowQueryToken) {
    tok = new URL(request.url).searchParams.get('token') || '';
  }
  if (!tok) return null;
  // Her iki karşılaştırma da (tanımlıysa) çalıştırılır; kısa devre ile rol/uzunluk sızmaz.
  const [isFull, isRo] = await Promise.all([
    fullTok ? timingSafeEqual(tok, fullTok) : Promise.resolve(false),
    roTok ? timingSafeEqual(tok, roTok) : Promise.resolve(false),
  ]);
  if (isFull) return 'full';
  if (isRo) return 'readonly';
  return null;
}

/**
 * v7.5.0: oturum defteri anahtarı. İstemci Mcp-Session-Id gönderirse o (sanitize edilmiş),
 * yoksa Authorization başlığının SHA-256 öneki kullanılır — ham token hiçbir yerde tutulmaz.
 */
async function sessionKeyFor(request) {
  const raw = (request.headers.get('Mcp-Session-Id') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  const auth = request.headers.get('Authorization') || '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(auth));
  const tok = [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${raw ? `h-${raw}` : 's'}-${tok}`;
}

/** MCP Streamable HTTP oturum başlıkları (istemci aynı oturumu sürdürebilsin). */
function withSession(res, sessionId) {
  const h = new Headers(res.headers);
  if (sessionId) h.set('Mcp-Session-Id', sessionId);
  h.set('MCP-Protocol-Version', '2025-06-18');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

function getRelayStub(env) {
  const id = env.PHONE_RELAY.idFromName('primary-phone');
  return env.PHONE_RELAY.get(id);
}

// ---------- TV (TradingView) beslemesi (v7.7) ----------
// Kota: TV tarayıcı API'si (scanner) sunucu tarafından çekilir (CORS yok).
// Mumlar: env.TV_CHARTDATA_URL tanımlıysa TV grafik verisi (UDF biçimi) çekilir;
// tanımlı değilse 503 tv_not_configured döner ve istemci zinciri Yahoo'ya düşer.
const TV_SCAN_URL = 'https://scanner.tradingview.com/global/scan';
const TV_RESOLUTION = { 1: '1', 5: '5', 15: '15', 30: '30', 60: '60', 120: '120', 240: '240', D: 'D', W: 'W', M: 'M' };
const TV_SPAN_SEC = { 1: 60, 5: 300, 15: 900, 30: 1800, 60: 3600, 120: 7200, 240: 14400, D: 86400, W: 604800, M: 2592000 };

function tvSymbolOf(asset) {
  if (!asset) return null;
  if (asset.tv) return asset.tv;
  if (asset.market === 'BIST') return `BIST:${asset.code}`;
  if (asset.id === 'EMTIA:ONSALTIN') return 'TVC:GOLD';
  if (asset.id === 'FX:USDTRY') return 'FX_IDC:USDTRY';
  return null; // gram sentezi her yerde ons × kur ile hesaplanır
}

const withEtag = (res, etag) => {
  const h = new Headers(res.headers);
  h.set('ETag', etag);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
};

async function tvScanQuote(asset) {
  if (asset.synthetic === 'gram') {
    const [ons, fx] = await Promise.all([
      tvScanQuote(findAsset('EMTIA:ONSALTIN')),
      tvScanQuote(findAsset('FX:USDTRY')),
    ]);
    if (ons?.price == null || fx?.price == null) return null;
    return {
      symbol: asset.id,
      price: (ons.price * fx.price) / ONS_GRAM,
      changePct: ons.changePct != null && fx.changePct != null
        ? ((1 + ons.changePct / 100) * (1 + fx.changePct / 100) - 1) * 100 : null,
      source: 'tradingview', asOf: new Date().toISOString(),
    };
  }
  const sym = tvSymbolOf(asset);
  if (!sym) return null;
  const r = await fetch(TV_SCAN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Borsam/1.0' },
    body: JSON.stringify({ symbols: { tickers: [sym] }, columns: ['close', 'change', 'open', 'high', 'low', 'volume'] }),
  });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  const row = j?.data?.[0]?.d;
  if (!Array.isArray(row) || row[0] == null) return null;
  return {
    symbol: asset.id, price: row[0], changePct: row[1] ?? null,
    open: row[2] ?? null, high: row[3] ?? null, low: row[4] ?? null, volume: row[5] ?? null,
    source: 'tradingview', asOf: new Date().toISOString(),
  };
}

async function tvQuoteRoute(assetId) {
  const asset = findAsset(assetId);
  if (!asset) return json({ ok: false, error: 'Varlık bulunamadı.', code: 'unknown_asset' }, 400);
  const q = await tvScanQuote(asset).catch(() => null);
  if (!q) return json({ ok: false, error: 'TV kotası alınamadı.', code: 'tv_unavailable' }, 502);
  return json({ ok: true, data: q, meta: { source: 'TradingView', delayed: false }, warnings: [] });
}

async function tvCandlesRoute(request, env, assetId, url) {
  const asset = findAsset(assetId);
  if (!asset) return json({ ok: false, error: 'Varlık bulunamadı.', code: 'unknown_asset' }, 400);
  const feedUrl = env?.TV_CHARTDATA_URL;
  if (!feedUrl) {
    return json({ ok: false, error: 'TV grafik beslemesi bu dağıtımda yapılandırılmadı (TV_CHARTDATA_URL).', code: 'tv_not_configured' }, 503);
  }
  const sym = tvSymbolOf(asset);
  if (!sym) return json({ ok: false, error: 'TV sembolü bilinmiyor.', code: 'tv_symbol_unknown' }, 400);
  const tf = TV_RESOLUTION[url.searchParams.get('tf') || 'D'] ? (url.searchParams.get('tf') || 'D') : 'D';
  const limit = Math.min(2500, Math.max(1, Number(url.searchParams.get('limit') || 80) || 80));
  const now = Math.floor(Date.now() / 1000);
  const span = TV_SPAN_SEC[tf] ?? 86400;
  const r = await fetch(feedUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Borsam/1.0' },
    body: JSON.stringify({ symbol: sym, resolution: tf, from: now - span * (limit + 5), to: now, countback: limit }),
  }).catch(() => null);
  if (!r?.ok) return json({ ok: false, error: 'TV mumları alınamadı.', code: 'tv_unavailable' }, 502);
  const udf = await r.json().catch(() => null);
  const t = Array.isArray(udf?.t) ? udf.t : [];
  const candles = t.map((sec, i) => ({
    time: sec * 1000,
    open: udf.o?.[i] ?? null, high: udf.h?.[i] ?? null, low: udf.l?.[i] ?? null,
    close: udf.c?.[i] ?? null, volume: udf.v?.[i] ?? 0,
  })).filter((b) => b.open != null && b.close != null);
  if (!candles.length) return json({ ok: false, error: 'TV mumları boş döndü.', code: 'tv_unavailable' }, 502);
  const etag = `W/"tv-${asset.id}-${tf}-${limit}-${candles.at(-1).time}-${candles.length}"`;
  if ((request.headers.get('If-None-Match') || '') === etag) {
    return withCors(new Response(null, { status: 304, headers: { ETag: etag } }));
  }
  return withEtag(json({
    ok: true,
    data: { symbol: asset.id, timeframe: tf, candles, count: candles.length, source: 'tradingview' },
    meta: { source: 'TradingView', delayed: false },
    warnings: [],
  }), etag);
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const url = new URL(request.url);
    const origin = url.origin;
    const p = url.pathname.replace(/\/+$/, '') || '/';

    const relayStub = env?.PHONE_RELAY ? getRelayStub(env) : null;
    const phoneStatus = async () => {
      if (!relayStub) return { phoneConnected: false, phoneForeground: false };
      try {
        const r = await relayStub.fetch('https://relay.internal/internal/status');
        return await r.json();
      } catch {
        return { phoneConnected: false, phoneForeground: false };
      }
    };
    const phoneCall = async (method, params = {}, timeoutMs = 15_000, sessionId = '') => {
      if (!relayStub) throw new Error('Telefon Relay Durable Object bağlı değil.');
      const r = await relayStub.fetch('https://relay.internal/internal/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, params, timeoutMs, sessionId }),
      });
      const data = await r.json();
      if (!data.ok) throw new Error(data.error || `Telefon hatası (${r.status})`);
      return data.result;
    };
    const getProposalResult = async (proposalId, sessionId) => {
      if (!relayStub) throw new Error('Telefon Relay Durable Object bağlı değil.');
      const query = new URLSearchParams({ proposalId: String(proposalId ?? ''), sessionId: String(sessionId ?? '') });
      const r = await relayStub.fetch(`https://relay.internal/internal/proposal?${query}`);
      const data = await r.json().catch(() => ({ ok: false, error: 'Proposal yanıtı okunamadı.' }));
      if (!data.ok) throw new Error(data.error || 'Proposal sonucu bulunamadı.');
      // Relay üst düzey status/commandId/mutationApplied alanlarını hesaplar;
      // yalnız data.result döndürmek bu güvenlik alanlarını kaybeder.
      // mcp tarafındaki canonical normalizasyon hem bu zarfı hem de eski
      // data.result-only adapter'ları aynı fail-closed kurallarla okur.
      return data;
    };

    // ---------- Herkese açık doküman & sağlık uçları ----------
    if (p === '/health') {
      const configured = Boolean(env?.MCP_TOKEN || env?.READONLY_TOKEN);
      const verFields = {
        service: 'borsam-mcp',
        ...versionInfo(),
      };
      // D3: token tanımlı değilse sağlık uç noktası 503 + configured:false döner.
      if (!configured) {
        return json({
          ok: false, configured: false, reason: 'MCP_TOKEN missing',
          ...verFields,
          fetchedAt: new Date().toISOString(),
        }, 503);
      }
      const ps = await phoneStatus();
      return json({
        ok: true,
        configured: true,
        ...verFields,
        fetchedAt: new Date().toISOString(),
        bist: bistStatus(),
        phone: ps,
        agent: {
          contractVersion: CONTRACT_VERSION,
          tools: MCP_TOOLS.length,
          readOnlyTools: MCP_TOOLS.filter((t) => !t.mutating && t.group !== 'phone').length,
          phoneTools: MCP_TOOLS.filter((t) => t.group === 'phone').length,
          budgetsPerMinute: {
            read: AGENT_LIMITS.readCostPerMinute,
            phone: AGENT_LIMITS.phoneCostPerMinute,
            scan: AGENT_LIMITS.scanCostPerMinute,
          },
          dedupe: { readReuseMs: AGENT_LIMITS.readReuseMs, mutationCooldownMs: AGENT_LIMITS.mutationCooldownMs },
          loopGuard: { threshold: AGENT_LIMITS.failureLoopThreshold, windowMs: AGENT_LIMITS.failureLoopWindowMs },
          contractUrl: `${origin}/contract.json`,
        },
      });
    }
    // v7.5.0: dışarıdaki ajanların tek istekle alabileceği skill belgesi (yeni yetki vermez).
    if (p === '/skill.md' || p === '/skill') {
      return withCors(new Response(buildSkillMd(origin), {
        status: 200,
        headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
      }));
    }
    if (p === '/llms.txt') {
      return withCors(new Response(buildLlmsTxt(origin), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
    }
    if (p === '/llms-full.txt') {
      return withCors(new Response(buildLlmsFull(origin), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } }));
    }
    if (p === '/guide' || p === '/') {
      return withCors(new Response(buildGuideHtml(origin), { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
    }
    if (p === '/openapi.json') return json(buildOpenApi(origin));
    // v7.5.0: makine-okur ajan sözleşmesi (token gerekmez; gizli veri içermez).
    if (p === '/contract.json') return json(agentContract({ tools: MCP_TOOLS, origin }), 200);
    // v7.5.0: sürüm geçmişi artık araç yanıtlarında değil, burada (ajan bağlamı şişmesin).
    if (p === '/changelog') return json({ ok: true, version: WORKER_VERSION, appVersion: APP_VERSION, build: APP_BUILD, schemaVersion: SCHEMA_VERSION, changelog: CHANGELOG }, 200);

    // ---------- Telefon WebSocket Köprüsü (yalnız tam MCP_TOKEN) ----------
    if (p === '/ws/phone') {
      const role = await authRole(request, env, true);
      if (role !== 'full') return json({ error: 'Yetkisiz telefon bağlantısı. MCP_TOKEN gerekir.' }, 401);
      if (!relayStub) return json({ error: 'Telefon Relay Durable Object yapılandırılmamış.' }, 503);
      return relayStub.fetch(request);
    }

    // ---------- Korumalı MCP ve REST uçları ----------
    const role = await authRole(request, env, false);
    if (!role) {
      const msg = env?.MCP_TOKEN ? 'Yetkisiz istek. Authorization: Bearer <TOKEN> ekleyin.' : 'Sunucuda MCP_TOKEN tanımlanmamış.';
      // D4: 401 her zaman Bearer challenge + MCP JSON-RPC -32001 taşır.
      const body = p === '/mcp'
        ? { jsonrpc: '2.0', id: null, error: { code: -32001, message: msg }, ok: false, data: null, warnings: [] }
        : { ok: false, error: msg, data: null, warnings: [], guide: `${origin}/guide` };
      return withCors(Response.json(body, { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="borsam"' } }));
    }

    const sessionId = await sessionKeyFor(request);
    const ctx = {
      origin, role, sessionId,
      phoneCall: (method, params, timeoutMs) => phoneCall(method, params, timeoutMs, sessionId),
      getProposalResult: (proposalId) => getProposalResult(proposalId, sessionId),
      phoneStatus, fetchFn: env?.FETCH_FN ?? null,
    };

    // MCP Streamable HTTP (JSON-RPC 2.0, tekil + batch istekler)
    if (p === '/mcp') {
      if (request.method !== 'POST') return json({ error: 'POST bekleniyor (Streamable HTTP JSON-RPC).' }, 405);
      let body;
      try { body = await request.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON parse hatası.' } }, 400); }
      if (Array.isArray(body)) {
        if (!body.length) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Boş batch isteği.' } }, 400);
        const results = (await Promise.all(body.map((item) => handleMcpJsonRpc(item, ctx)))).filter((r) => r !== null);
        if (!results.length) return withSession(withCors(new Response(null, { status: 202 })), sessionId);
        return withSession(json(results), sessionId);
      }
      const resp = await handleMcpJsonRpc(body, ctx);
      if (resp === null) return withSession(withCors(new Response(null, { status: 202 })), sessionId);
      return withSession(json(resp), sessionId);
    }

    // Sade REST Uçları (/api/*)
    try {
      const restTool = async (name, args) => {
        const r = await runTool(name, args, ctx);
        const textItem = r.content?.find((item) => item?.type === 'text');
        let payload;
        try { payload = JSON.parse(textItem?.text || '{}'); } catch {
          return json({ ok: false, error: 'Araç yanıtı okunamadı.', data: null, code: 'invalid_tool_response', warnings: [] }, 502);
        }
        // MCP image content'i REST'te de kaybolmasın. Metin zarfı aynı kalır;
        // JPEG/base64 alanları ayrıca images[] içinde taşınır.
        const images = (r.content ?? [])
          .filter((item) => item?.type === 'image' && typeof item.data === 'string')
          .map((item) => ({ base64: item.data, mimeType: item.mimeType || 'image/jpeg' }));
        return json({ ...payload, ...(images.length ? { images } : {}) }, r.isError ? 400 : 200);
      };
      if (p === '/api/status') return restTool('get_market_status', {});
      if (p === '/api/search') return restTool('search_assets', { query: url.searchParams.get('q') || '', limit: url.searchParams.get('limit') || 20 });
      if (p.startsWith('/api/quote/')) return restTool('get_quote', { symbol: decodeURIComponent(p.slice('/api/quote/'.length)) });
      if (p.startsWith('/api/candles/')) {
        // ETag'li mumlar (v7.7, P2-13): seri değişmediyse 304 → gövde/bütçe tasarrufu.
        const symbol = decodeURIComponent(p.slice('/api/candles/'.length));
        const tf = url.searchParams.get('tf') || 'D';
        const limit = Number(url.searchParams.get('limit') || 80);
        const r = await runTool('get_candles', { symbol, timeframe: tf, limit }, ctx);
        let envObj = {};
        try { envObj = JSON.parse(r.content?.[0]?.text || '{}'); } catch { /* boş zarf */ }
        if (r.isError) return json(envObj, 400);
        const candles = envObj.data?.candles ?? envObj.candles ?? [];
        const etag = `W/"c-${symbol}-${tf}-${limit}-${candles.at(-1)?.time ?? 0}-${candles.length}"`;
        if ((request.headers.get('If-None-Match') || '') === etag) {
          return withCors(new Response(null, { status: 304, headers: { ETag: etag } }));
        }
        return withEtag(json(envObj, 200), etag);
      }
      if (p.startsWith('/api/analyze/')) {
        const code = decodeURIComponent(p.slice('/api/analyze/'.length));
        const tf = url.searchParams.get('tf') || 'D';
        const res = await runTool('get_full_analysis', { symbol: code, timeframe: tf }, ctx);
        const txt = res.content?.[0]?.text || '{}';
        return json(JSON.parse(txt), res.isError ? 400 : 200);
      }
      if (p.startsWith('/api/scan/')) {
        const univ = decodeURIComponent(p.slice('/api/scan/'.length));
        const args = {
          universe: univ,
          preset: url.searchParams.get('preset') || 'all',
          timeframe: url.searchParams.get('tf') || url.searchParams.get('timeframe') || 'D',
          limit: url.searchParams.get('limit') || 30,
        };
        for (const key of ['minRsi', 'maxRsi', 'minVolumeRatio', 'minScore', 'limit']) {
          const raw = url.searchParams.get(key);
          if (raw == null || raw === '') continue;
          const numeric = Number(raw);
          args[key] = Number.isFinite(numeric) ? numeric : raw;
        }
        // REST ile MCP aynı runTool planına girer: rol/bütçe/dedupe/döngü,
        // ortak hata taksonomisi ve claim/meta zarfı iki yüzeyde de aynıdır.
        return restTool('scan_bist', args);
      }
      // TV beslemesi (v7.7): kota her rolde, mumlar env.TV_CHARTDATA_URL ile.
      if (p.startsWith('/api/tv/quote/')) {
        return tvQuoteRoute(decodeURIComponent(p.slice('/api/tv/quote/'.length)));
      }
      if (p.startsWith('/api/tv/candles/')) {
        return tvCandlesRoute(request, env, decodeURIComponent(p.slice('/api/tv/candles/'.length)), url);
      }
      // Kullanıcı durumu yedeği (v7.7, P2-11): okuma her rolde, yazma yalnız tam token.
      if (p === '/api/user-state') {
        if (!relayStub) return json({ error: 'Telefon Relay Durable Object yapılandırılmamış.' }, 503);
        if (request.method === 'GET') {
          const r = await relayStub.fetch('https://relay.internal/internal/user-state');
          return json(await r.json().catch(() => ({ ok: false, error: 'Durum okunamadı.' })), r.ok ? 200 : 502);
        }
        if (request.method === 'PUT') {
          if (role !== 'full') return json({ error: 'Kullanıcı durumu yalnızca tam yetkili MCP_TOKEN ile yazılabilir.' }, 403);
          const body = await request.json().catch(() => null);
          const blobError = userBlobError(body?.blob);
          if (blobError) return json({ ok: false, error: blobError }, 400);
          if (JSON.stringify(body.blob).length > 512_000) return json({ error: 'blob çok büyük (en fazla ~512 KB).' }, 413);
          const r = await relayStub.fetch('https://relay.internal/internal/user-state', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ blob: body.blob }),
          });
          return json(await r.json().catch(() => ({ ok: false, error: 'Durum kaydedilemedi.' })), r.ok ? 200 : 502);
        }
        return json({ error: 'GET veya PUT bekleniyor.' }, 405);
      }
      // Kaçırılmış alarmlar (v7.7, P2-12): olay listesi her rolde, onay yalnız tam token.
      if (p === '/api/alarms/events') {
        if (!relayStub) return json({ ok: true, events: [] });
        const r = await relayStub.fetch('https://relay.internal/internal/alarm-events');
        return json(await r.json().catch(() => ({ ok: true, events: [] })));
      }
      if (p === '/api/alarms/ack') {
        if (request.method !== 'POST') return json({ error: 'POST bekleniyor.' }, 405);
        if (role !== 'full') return json({ error: 'Alarm onayı tam token ister.' }, 403);
        if (!relayStub) return json({ error: 'Telefon Relay Durable Object yapılandırılmamış.' }, 503);
        const r = await relayStub.fetch('https://relay.internal/internal/alarm-events/ack', { method: 'POST', body: '{}' });
        return json(await r.json().catch(() => ({ ok: false } )), r.ok ? 200 : 502);
      }
      if (p === '/api/phone/command') {
        if (request.method !== 'POST') return json({ ok: false, error: 'POST bekleniyor.' }, 405);
        if (role !== 'full') return json({ error: 'Telefon komutu için tam yetkili MCP_TOKEN gerekir.' }, 403);
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object' || Array.isArray(body)
          || typeof body.method !== 'string' || !body.method.trim()) {
          return json({ ok: false, error: 'Geçersiz istek: string method alanını gönderin.', data: null, code: 'invalid_value', warnings: [] }, 400);
        }
        const params = body.params ?? {};
        if (typeof params !== 'object' || Array.isArray(params)) {
          return json({ ok: false, error: 'params bir nesne olmalıdır.', data: null, code: 'invalid_value', warnings: [] }, 400);
        }
        const spec = MCP_TOOLS.find((tool) => tool.name === body.method);
        if (!spec || spec.group !== 'phone') {
          return json({
            ok: false, data: null, code: 'phone_tool_required', warnings: [],
            error: 'Bu uç yalnız MCP telefon grubu araçlarını kabul eder; bilinmeyen veya bulut araçları Relay’e gönderilemez.',
          }, 400);
        }
        // Ham Relay passthrough yok. runTool; onay/proposal, bütçe, dedupe,
        // döngü guard'ı ve ortak claim/meta zarfını aynı şekilde uygular.
        // timeoutMs araç bazında sabittir; istemcinin Relay zaman aşımını
        // keyfi uzattırmasına izin verilmez.
        return restTool(body.method, params);
      }
      return json({ error: 'Uç nokta bulunamadı.', guide: `${origin}/guide` }, 404);
    } catch (e) {
      return json({ error: e.message || String(e) }, 500);
    }
  },
};
