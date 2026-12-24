import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isMethodAllowed, cleanBaseUrl, wsUrlFromBase, mcpConfigJson, McpBridgeClient,
} from '../src/mcp-bridge.js';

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

test('McpBridgeClient dispatches allowed commands and rejects disallowed ones cleanly', async () => {
  const sent = [];
  const ws = { readyState: 1, send: (s) => sent.push(JSON.parse(s)) };
  const client = new McpBridgeClient({
    getConfig: () => ({ permission: 'chart_alert' }),
    handlers: {
      draw_layer: async ({ layer }) => ({ ok: true, layer }),
      toggle_watchlist: async () => ({ ok: true }),
    },
  });
  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '1', method: 'draw_layer', params: { layer: 'destek' } }));
  assert.equal(sent[0].ok, true);
  assert.equal(sent[0].result.layer, 'destek');

  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '2', method: 'toggle_watchlist', params: { symbol: 'THYAO' } }));
  assert.equal(sent[1].ok, false);
  assert.match(sent[1].error, /reddedildi/i);
  assert.equal(client.logs.length, 2);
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

test('proxy_yahoo handler uses strict Yahoo chart path allowlist (no traversal / query injection)', () => {
  const mainJs = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const start = mainJs.indexOf('async proxy_yahoo({ path })');
  const body = mainJs.slice(start, start + 700);
  assert.ok(body.includes("path.includes('..')"));
  assert.ok(body.includes('interval=(1m|5m|15m|30m|60m|1d|1wk|1mo)'));
  assert.ok(body.includes('includePrePost=false'));
});
