// Borsam v7 Cloudflare Worker Giriş Noktası.
// Açık: /health, /llms.txt, /llms-full.txt, /guide, /openapi.json
// Korumalı (Bearer Token): POST /mcp, /api/*, WSS /ws/phone
import { PhoneRelay } from './relay-do.js';
import { handleMcpJsonRpc, runTool, MCP_TOOLS } from './mcp.js';
import { AGENT_LIMITS, CONTRACT_VERSION, agentContract } from './lib/agent.js';
import { buildLlmsTxt, buildLlmsFull, buildGuideHtml, buildOpenApi, buildSkillMd } from './guide.js';
import { scanBist, validateScanRequest, resolveTf } from './market.js';
import { bistStatus } from './lib/market-status.js';
import { versionInfo, CHANGELOG, WORKER_VERSION, APP_VERSION, APP_BUILD, SCHEMA_VERSION } from './lib/version.js';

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
    const phoneCall = async (method, params = {}, timeoutMs = 15_000) => {
      if (!relayStub) throw new Error('Telefon Relay Durable Object bağlı değil.');
      const r = await relayStub.fetch('https://relay.internal/internal/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, params, timeoutMs }),
      });
      const data = await r.json();
      if (!data.ok) throw new Error(data.error || `Telefon hatası (${r.status})`);
      return data.result;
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
    const ctx = { origin, role, sessionId, phoneCall, phoneStatus, fetchFn: env?.FETCH_FN ?? null };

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
        return json(JSON.parse(r.content?.[0]?.text || '{}'), r.isError ? 400 : 200);
      };
      if (p === '/api/status') return restTool('get_market_status', {});
      if (p === '/api/search') return restTool('search_assets', { query: url.searchParams.get('q') || '', limit: url.searchParams.get('limit') || 20 });
      if (p.startsWith('/api/quote/')) return restTool('get_quote', { symbol: decodeURIComponent(p.slice('/api/quote/'.length)) });
      if (p.startsWith('/api/candles/')) {
        return restTool('get_candles', {
          symbol: decodeURIComponent(p.slice('/api/candles/'.length)),
          timeframe: url.searchParams.get('tf') || 'D',
          limit: Number(url.searchParams.get('limit') || 80),
        });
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
        const filters = {
          preset: url.searchParams.get('preset') || 'all',
          timeframe: url.searchParams.get('tf') || url.searchParams.get('timeframe') || 'D',
          minRsi: url.searchParams.get('minRsi'),
          maxRsi: url.searchParams.get('maxRsi'),
          minVolumeRatio: url.searchParams.get('minVolumeRatio'),
          minScore: url.searchParams.get('minScore'),
          limit: url.searchParams.get('limit') || 30,
        };
        // BOR-02/BOR-31: REST tarafı da sessiz varsayılana düşmez.
        const req = validateScanRequest({ universe: univ, preset: filters.preset, filters });
        const tfResolved = resolveTf(filters.timeframe);
        if (!req.ok) return json({ ok: false, ...req.error }, 400);
        if (!tfResolved) return json({ ok: false, reason: 'invalid_enum', code: 'invalid_timeframe', field: 'timeframe', value: String(filters.timeframe), allowed: ['1', '5', '15', '30', '60', '120', '240', 'D', 'W', 'M'] }, 400);
        const scanRes = await scanBist(req.universe.id, { ...filters, preset: req.preset, timeframe: tfResolved }, { phoneCall });
        return json(scanRes, scanRes?.ok === false ? 400 : 200);
      }
      if (p === '/api/phone/command' && request.method === 'POST') {
        if (role !== 'full') return json({ error: 'Telefon komutu için tam yetkili MCP_TOKEN gerekir.' }, 403);
        const body = await request.json();
        const result = await phoneCall(body.method, body.params ?? {}, body.timeoutMs ?? 15_000);
        return json({ ok: true, result });
      }
      return json({ error: 'Uç nokta bulunamadı.', guide: `${origin}/guide` }, 404);
    } catch (e) {
      return json({ error: e.message || String(e) }, 500);
    }
  },
};
