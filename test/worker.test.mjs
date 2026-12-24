import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { handleMcpJsonRpc, runTool, MCP_TOOLS } from '../src/mcp.js';
import { getBars, scanBist } from '../src/market.js';

function makeYahooJson(n = 120, base = 200, drift = 0.5) {
  const now = Math.floor(Date.now() / 1000);
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    ts.push(now - (n - i) * 86400);
    const cl = +(base + i * drift + Math.sin(i / 4) * 3.5).toFixed(2);
    o.push(+(cl - 0.6).toFixed(2));
    h.push(+(cl + 2.2).toFixed(2));
    l.push(+(cl - 2.0).toFixed(2));
    c.push(cl);
    v.push(200_000 + (i % 6 === 0 ? 350_000 : 10_000));
  }
  return {
    chart: { result: [{ meta: { currency: 'TRY', regularMarketPrice: c[n - 1], previousClose: c[n - 2] }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null },
  };
}

function makeMockEnv({ phoneConnected = true, phoneForeground = true, token = 'secret-full-123', roToken = 'secret-ro-456' } = {}) {
  const calls = [];
  const stub = {
    async fetch(urlOrReq, init) {
      const u = typeof urlOrReq === 'string' ? urlOrReq : urlOrReq.url;
      if (u.includes('/internal/status')) {
        return Response.json({ phoneConnected, phoneForeground, permissions: 'chart_alert', activeAsset: 'BIST:THYAO' });
      }
      if (u.includes('/internal/call')) {
        const body = JSON.parse(init.body);
        calls.push(body);
        if (!phoneConnected) return Response.json({ ok: false, error: 'Telefon bağlı değil.' }, { status: 503 });
        if (body.method === 'capture_chart_image') {
          return Response.json({ ok: true, result: { base64: 'AAAA', mimeType: 'image/jpeg', symbol: 'BIST:THYAO', timeframe: 'D', bytes: 3 } });
        }
        if (body.method === 'get_watchlist') {
          return Response.json({ ok: true, result: { watchlist: ['BIST:THYAO', 'EMTIA:GRAMALTIN'] } });
        }
        return Response.json({ ok: true, result: { ok: true, method: body.method, params: body.params } });
      }
      return Response.json({ ok: true });
    },
  };
  return {
    env: {
      MCP_TOKEN: token,
      READONLY_TOKEN: roToken,
      PHONE_RELAY: { idFromName: () => 'id1', get: () => stub },
    },
    calls,
  };
}

test('public guide/health/openapi endpoints respond without auth', async () => {
  const { env } = makeMockEnv();
  for (const path of ['/health', '/llms.txt', '/llms-full.txt', '/guide', '/openapi.json']) {
    const res = await worker.fetch(new Request(`https://borsam-mcp.workers.dev${path}`), env);
    assert.equal(res.status, 200, `${path} status`);
  }
  const health = await (await worker.fetch(new Request('https://borsam-mcp.workers.dev/health'), env)).json();
  assert.equal(health.ok, true);
  assert.equal(health.phone.phoneConnected, true);
  assert.equal(health.configured, true);
});

test('protected /mcp and /api/* reject missing/invalid token and enforce readonly role', async () => {
  const { env } = makeMockEnv();
  const r1 = await worker.fetch(new Request('https://borsam-mcp.workers.dev/mcp', { method: 'POST', body: '{}' }), env);
  assert.equal(r1.status, 401);

  const r2 = await worker.fetch(new Request('https://borsam-mcp.workers.dev/api/search?q=THYAO', {
    headers: { Authorization: 'Bearer secret-ro-456' },
  }), env);
  assert.equal(r2.status, 200);
  const d2 = await r2.json();
  assert.ok(d2.results.some((x) => x.code === 'THYAO'));

  // Readonly token cannot call mutating draw_layer tool
  const r3 = await worker.fetch(new Request('https://borsam-mcp.workers.dev/mcp', {
    method: 'POST',
    headers: { Authorization: 'Bearer secret-ro-456', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'draw_layer', arguments: { layer: 'destek' } } }),
  }), env);
  const d3 = await r3.json();
  assert.equal(d3.result.isError, true);

  // Readonly token cannot hit /api/phone/command
  const r4 = await worker.fetch(new Request('https://borsam-mcp.workers.dev/api/phone/command', {
    method: 'POST',
    headers: { Authorization: 'Bearer secret-ro-456', 'Content-Type': 'application/json' },
    body: JSON.stringify({ method: 'clear_drawings' }),
  }), env);
  assert.equal(r4.status, 403);
});

test('MCP JSON-RPC initialize, tools/list, resources, prompts, and phone image response work', async () => {
  const { env, calls } = makeMockEnv();
  const fullHeaders = { Authorization: 'Bearer secret-full-123', 'Content-Type': 'application/json' };

  const initRes = await (await worker.fetch(new Request('https://borsam-mcp.workers.dev/mcp', {
    method: 'POST', headers: fullHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }),
  }), env)).json();
  assert.equal(initRes.result.serverInfo.name, 'borsam-mcp');

  const listRes = await (await worker.fetch(new Request('https://borsam-mcp.workers.dev/mcp', {
    method: 'POST', headers: fullHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  }), env)).json();
  assert.equal(listRes.result.tools.length, MCP_TOOLS.length);
  assert.ok(listRes.result.tools.length >= 22);

  const imgRes = await (await worker.fetch(new Request('https://borsam-mcp.workers.dev/mcp', {
    method: 'POST', headers: fullHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'capture_chart_image', arguments: {} } }),
  }), env)).json();
  assert.equal(imgRes.result.content[0].type, 'image');
  assert.equal(imgRes.result.content[0].mimeType, 'image/jpeg');
  assert.equal(calls.at(-1).method, 'capture_chart_image');

  const guideRes = await handleMcpJsonRpc(
    { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'borsam://guide' } },
    { origin: 'https://borsam-mcp.workers.dev', role: 'full', phoneCall: async () => ({}), phoneStatus: async () => ({ phoneConnected: true }) },
  );
  assert.ok(guideRes.result.contents[0].text.includes('Borsam v7 Hibrit MCP'));

  const promptRes = await handleMcpJsonRpc(
    { jsonrpc: '2.0', id: 5, method: 'prompts/get', params: { name: 'tam_teknik_inceleme', arguments: { symbol: 'ASELS' } } },
    { origin: 'https://borsam-mcp.workers.dev', role: 'full', phoneCall: async () => ({}), phoneStatus: async () => ({}) },
  );
  assert.ok(promptRes.result.messages[0].content.text.includes('ASELS'));
});

test('getBars, get_full_analysis, and scanBist run pure JS analysis cleanly', async () => {
  const fetchFn = async () => makeYahooJson(140, 220, 0.45);
  const { asset, bars } = await getBars('THYAO', 'D', 120, { fetchFn });
  assert.equal(asset.code, 'THYAO');
  assert.ok(bars.length >= 60);

  const full = await runTool('get_full_analysis', { symbol: 'THYAO', timeframe: 'D' }, { role: 'readonly', fetchFn, phoneStatus: async () => ({}) });
  const parsed = JSON.parse(full.content[0].text);
  assert.equal(parsed.symbol, 'BIST:THYAO');
  assert.ok(parsed.scorecard.score >= 0 && parsed.scorecard.score <= 100);
  assert.ok(Array.isArray(parsed.supportResistance));

  const scan = await scanBist('bist30', { preset: 'all', limit: 10 }, { fetchFn });
  assert.equal(scan.breadth.total, 30);
  assert.equal(scan.results.length, 10);
});
