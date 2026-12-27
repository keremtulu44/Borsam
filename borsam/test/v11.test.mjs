import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isMethodAllowed, cleanBaseUrl, wsUrlFromBase, mcpConfigJson, McpBridgeClient,
} from '../src/mcp-bridge.js';
import { validateYahooPath } from '../src/yahoo-path.js';
import { proxyYahoo } from '../src/net.js';

test('mcp-bridge URL helpers convert http/https/ws cleanly and build valid MCP config JSON', () => {
  assert.equal(cleanBaseUrl('https://borsam-mcp.workers.dev///'), 'https://borsam-mcp.workers.dev');
  assert.equal(cleanBaseUrl('wss://borsam-mcp.workers.dev/'), 'https://borsam-mcp.workers.dev');
  assert.equal(wsUrlFromBase('https://borsam-mcp.workers.dev', 'abc 123'), 'wss://borsam-mcp.workers.dev/ws/phone?token=abc%20123');
  const cfg = JSON.parse(mcpConfigJson('https://borsam-mcp.workers.dev', 'tok'));
  assert.equal(cfg.mcpServers.borsam.url, 'https://borsam-mcp.workers.dev/mcp');
  assert.equal(cfg.mcpServers.borsam.headers.Authorization, 'Bearer tok');
});

test('mcp-bridge enforces readonly / chart_alert / full permission profiles strictly', () => {
  assert.equal(isMethodAllowed('get_watchlist', {}, 'readonly'), true);
  assert.equal(isMethodAllowed('proxy_yahoo', { path: '/v8/finance/chart/THYAO.IS' }, 'readonly'), true);
  assert.equal(isMethodAllowed('manage_alerts', { action: 'list' }, 'readonly'), true);
  assert.equal(isMethodAllowed('manage_alerts', { action: 'add' }, 'readonly'), false);
  assert.equal(isMethodAllowed('draw_layer', { layer: 'destek' }, 'readonly'), false);

  assert.equal(isMethodAllowed('draw_layer', { layer: 'destek' }, 'chart_alert'), true);
  assert.equal(isMethodAllowed('capture_chart_image', {}, 'chart_alert'), true);
  assert.equal(isMethodAllowed('toggle_watchlist', { symbol: 'THYAO' }, 'chart_alert'), false);

  assert.equal(isMethodAllowed('toggle_watchlist', { symbol: 'THYAO' }, 'full'), true);
});

test('McpBridgeClient dispatches allowed commands after approval and rejects disallowed ones cleanly', async () => {
  const sent = [];
  const ws = { readyState: 1, send: (s) => sent.push(JSON.parse(s)) };
  let drawCalls = 0;
  const client = new McpBridgeClient({
    asyncApproval: true,
    getConfig: () => ({ permission: 'chart_alert' }),
    getCommandContext: () => ({ symbol: 'BIST:THYAO', timeframe: 'D' }),
    handlers: {
      draw_layer: async ({ layer }) => { drawCalls += 1; return { ok: true, layer }; },
      toggle_watchlist: async () => ({ ok: true }),
    },
  });
  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '1', method: 'draw_layer', params: { layer: 'destek' } }));
  assert.equal(sent[0].ok, true);
  assert.equal(sent[0].result.status, 'approval_required');
  assert.equal(drawCalls, 0);
  await client.approveProposal(sent[0].result.proposalId, { scopeKey: 'BIST:THYAO#D' });
  assert.equal(drawCalls, 1);
  const applied = sent.find((message) => message.type === 'proposal:result');
  assert.equal(applied.result.result.layer, 'destek');

  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '2', method: 'toggle_watchlist', params: { symbol: 'THYAO' } }));
  const denied = sent.find((message) => message.id === '2');
  assert.equal(denied.ok, false);
  assert.match(denied.error, /reddedildi/i);
  assert.equal(client.logs.length, 2);
});

test('McpBridgeClient connect hatalarında native referansına bağlı kalmaz; güvenli hata durumu döner', async () => {
  const invalid = new McpBridgeClient({
    getConfig: () => ({ url: 'http://borsam-mcp.workers.dev', token: 'tok' }),
    handlers: {},
  });
  await invalid.connect();
  assert.equal(invalid.state, 'error');
  assert.match(invalid.lastError, /Güvenli HTTPS\/WSS/);

  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class {
    constructor() { throw new Error('soket açılamadı'); }
  };
  try {
    const failed = new McpBridgeClient({
      getConfig: () => ({ url: 'https://borsam-mcp.workers.dev', token: 'tok' }),
      handlers: {},
    });
    await failed.connect();
    assert.equal(failed.state, 'error');
    assert.equal(failed.lastError, 'soket açılamadı');
    assert.equal(failed.wantOpen, false);
  } finally {
    if (originalWebSocket === undefined) delete globalThis.WebSocket;
    else globalThis.WebSocket = originalWebSocket;
  }
});

test('v7 Android manifest declares Foreground Service & WakeLock and MainActivity registers plugin', () => {
  const manifest = fs.readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  for (const perm of ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_DATA_SYNC', 'POST_NOTIFICATIONS', 'WAKE_LOCK']) {
    assert.ok(manifest.includes(perm), `Manifest eksik izin: ${perm}`);
  }
  assert.ok(manifest.includes('McpBridgeService'));
  const mainJava = fs.readFileSync(new URL('../android/app/src/main/java/tr/borsam/app/MainActivity.java', import.meta.url), 'utf8');
  assert.ok(mainJava.includes('registerPlugin(McpBridgePlugin.class)'));
  const mainJs = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(mainJs.includes('mcp-settings-card'));
  assert.ok(!mainJs.includes('auto.clearAll('));
});

test('mcp-bridge rejects insecure remote ws:// URLs (token leak prevention)', () => {
  assert.equal(wsUrlFromBase('http://borsam-mcp.workers.dev', 'tok'), '');
  assert.equal(wsUrlFromBase('https://borsam-mcp.workers.dev', 'tok'), 'wss://borsam-mcp.workers.dev/ws/phone?token=tok');
  assert.equal(wsUrlFromBase('http://localhost:8787', 'tok'), 'ws://localhost:8787/ws/phone?token=tok');
});

test('proxy_yahoo uses the same strict Yahoo chart allowlist and browser proxy URL', async () => {
  const valid = '/v8/finance/chart/THYAO.IS?interval=1d&period1=1700000000&period2=1700086400&includePrePost=false';
  const invalid = [
    '/v8/finance/chart/THYAO.IS',
    '/v8/finance/chart/../../v7/finance/options/THYAO',
    '/v8/finance/chart/THYAO.IS?interval=1d&period1=1&period2=2&includePrePost=false&foo=bar',
    '/v8/finance/chart/THYAO.IS?interval=evil&period1=1&period2=2&includePrePost=false',
    '/v8/finance/chart/THYAO.IS%2F..%2Fsecret?interval=1d&period1=1&period2=2&includePrePost=false',
  ];
  assert.equal(validateYahooPath(valid), true);
  for (const path of invalid) assert.equal(validateYahooPath(path), false, path);

  const mainJs = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(mainJs.includes('return proxyYahoo(path)'), 'handler aynı doğrulayıcıyı kullanmalı');

  const oldFetch = globalThis.fetch;
  const oldWindow = globalThis.window;
  const calls = [];
  globalThis.window = {};
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return Response.json({ chart: { result: [{}] } });
  };
  try {
    const body = await proxyYahoo(valid);
    assert.ok(body.chart.result, 'geçerli istek Yahoo yanıtını döndürmeli');
    assert.deepEqual(calls, [`/yahoo${valid}`], 'tarayıcıda yalnızca /yahoo vekiline gitmeli');
    for (const path of invalid) await assert.rejects(proxyYahoo(path), /Geçersiz Yahoo yolu/);
    assert.equal(calls.length, 1, 'geçersiz istekte ağ çağrısı yapılmamalı');
  } finally {
    if (oldFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = oldFetch;
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
});
