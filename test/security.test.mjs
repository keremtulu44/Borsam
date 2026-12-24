import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { handleMcpJsonRpc } from '../src/mcp.js';
import { PhoneRelay } from '../src/relay-do.js';
import { validateYahooPath, BIST30, BIST50 } from '../src/market.js';
import { ALL_ASSETS } from '../src/lib/assets.js';

const FULL = 'secret-full-123';
const RO = 'secret-ro-456';
const base = 'https://borsam-mcp.workers.dev';

function mockEnv() {
  const stub = {
    async fetch(u, init) {
      if (String(u).includes('/internal/status')) {
        return Response.json({ phoneConnected: true, phoneForeground: true, permissions: 'chart_alert' });
      }
      if (String(u).includes('/internal/call')) {
        return Response.json({ ok: true, result: { ok: true } });
      }
      return Response.json({ ok: true });
    },
  };
  return { MCP_TOKEN: FULL, READONLY_TOKEN: RO, PHONE_RELAY: { idFromName: () => 'id', get: () => stub } };
}

function callMcp(body, token = FULL, env = mockEnv()) {
  return worker.fetch(new Request(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }), env);
}

test('JSON-RPC batch, notifications (202), protocol negotiation and invalid params', async () => {
  const batch = await callMcp([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'ping' },
  ]);
  assert.equal(batch.status, 200);
  const arr = await batch.json();
  assert.equal(arr.length, 2);
  assert.equal(arr[0].result.protocolVersion, '2025-06-18');
  assert.deepEqual(arr[1].result, {});

  const unknownProto = await callMcp({ jsonrpc: '2.0', id: 3, method: 'initialize', params: { protocolVersion: '2099-01-01' } });
  assert.equal((await unknownProto.json()).result.protocolVersion, '2025-03-26');

  const onlyNotif = await callMcp({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } });
  assert.equal(onlyNotif.status, 202);

  const badCall = await callMcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: {} });
  assert.equal((await badCall.json()).error.code, -32602);
});

test('READONLY_TOKEN cannot reach ANY phone-group tool or phone resource', async () => {
  for (const name of ['get_phone_status', 'get_watchlist', 'capture_chart_image', 'draw_layer']) {
    const r = await callMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }, RO);
    assert.equal((await r.json()).result.isError, true, name);
  }
  const ctx = { origin: base, role: 'readonly', phoneCall: async () => ({ watchlist: [] }), phoneStatus: async () => ({}) };
  const res = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 2, method: 'resources/read', params: { uri: 'borsam://watchlist' } }, ctx);
  assert.equal(res.error.code, -32003);
});

test('Yahoo proxy path rejects traversal / query injection and BIST indices match symbols.json', () => {
  const valid = '/v8/finance/chart/THYAO.IS?interval=1d&period1=1700000000&period2=1700086400&includePrePost=false';
  assert.equal(validateYahooPath(valid), true);
  for (const bad of [
    '/v8/finance/chart/../../v7/finance/options/THYAO',
    '/v8/finance/chart/THYAO.IS?interval=1d&period1=1&period2=2&includePrePost=false&foo=bar',
    '/v8/finance/chart/THYAO.IS?interval=evil&period1=1&period2=2&includePrePost=false',
    'https://evil.example/v8/finance/chart/THYAO.IS',
    '/v8/finance/chart//THYAO.IS?interval=1d&period1=1&period2=2&includePrePost=false',
  ]) assert.equal(validateYahooPath(bad), false, bad);

  const codes = new Set(ALL_ASSETS.filter((a) => a.market === 'BIST').map((a) => a.code));
  for (const c of [...BIST30, ...BIST50]) assert.ok(codes.has(c), c);
  assert.equal(new Set(BIST30).size, 30);
  assert.equal(new Set(BIST50).size, 50);
});

function makeDoCtx() {
  const store = new Map();
  const sockets = [];
  let alarm = null;
  return {
    sockets,
    get alarm() { return alarm; },
    storage: {
      async get(k) { return store.get(k); },
      async put(k, v) { store.set(k, v); },
      async delete(k) { store.delete(k); },
      async setAlarm(t) { alarm = t; },
    },
    getWebSockets() { return sockets; },
    acceptWebSocket(ws) { sockets.push(ws); },
  };
}

function makeWs() {
  return {
    meta: null,
    sendCalls: [],
    serializeAttachment(m) { this.meta = m; },
    deserializeAttachment() { return this.meta; },
    send(s) { this.sendCalls.push(JSON.parse(s)); },
    close() {},
  };
}

function callDo(relay, method = 'draw_layer', timeoutMs = 5000) {
  return relay.fetch(new Request('https://relay.internal/internal/call', {
    method: 'POST',
    body: JSON.stringify({ method, params: {}, timeoutMs }),
  }));
}

test('PhoneRelay persists pending + alarm and isolates duplicate sockets', async () => {
  const ctx = makeDoCtx();
  const relay = new PhoneRelay(ctx, {});
  const ws1 = makeWs();
  relay.ctx.acceptWebSocket(ws1);
  ws1.serializeAttachment({ wsTag: 'ws_1', foreground: true });

  const c1 = callDo(relay, 'draw_layer', 5000);
  await new Promise((r) => setTimeout(r, 20));
  const saved = await ctx.storage.get('pendingCalls');
  assert.equal((saved ?? []).length, 1);
  assert.equal(saved[0].wsTag, 'ws_1');
  assert.ok(ctx.alarm > Date.now());
  const id1 = ws1.sendCalls.at(-1).id;

  // Hibernasyon benzetimi: yeni DO örneği aynı SQLite deposunu okur, alarm süresi dolmuş kaydı temizler.
  const fresh = new PhoneRelay(ctx, {});
  saved[0].expiresAt = Date.now() - 1000;
  await ctx.storage.put('pendingCalls', saved);
  await fresh.alarm();
  assert.equal(((await ctx.storage.get('pendingCalls')) ?? []).length, 0);

  // Yeni telefon soketi bağlanır; eski soket kapanınca yalnızca kendi komutu iptal olur.
  const ws2 = makeWs();
  relay.ctx.acceptWebSocket(ws2);
  ws2.serializeAttachment({ wsTag: 'ws_2', foreground: true });
  const c2 = callDo(relay, 'open_asset', 5000);
  await new Promise((r) => setTimeout(r, 20));
  await relay.webSocketClose(ws1);
  assert.equal((await c1).status, 504);
  assert.equal(((await ctx.storage.get('pendingCalls')) ?? []).length, 1);

  const id2 = ws2.sendCalls.at(-1).id;
  await relay.webSocketMessage(ws2, JSON.stringify({ type: 'reply', id: id2, ok: true, result: { ok: true } }));
  assert.deepEqual(await (await c2).json(), { ok: true, result: { ok: true } });
  assert.equal(((await ctx.storage.get('pendingCalls')) ?? []).length, 0);
  assert.ok(id1 !== id2);
});

test('PhoneRelay handles ws.send failure without leaking pending entries', async () => {
  const ctx = makeDoCtx();
  const relay = new PhoneRelay(ctx, {});
  const ws = makeWs();
  ws.serializeAttachment({ wsTag: 'ws_3' });
  ws.send = () => { throw new Error('socket closed'); };
  relay.ctx.acceptWebSocket(ws);
  const r = await callDo(relay, 'clear_drawings');
  assert.equal(r.status, 504);
  assert.match((await r.json()).error, /yazılamadı/i);
  assert.equal(((await ctx.storage.get('pendingCalls')) ?? []).length, 0);
});
