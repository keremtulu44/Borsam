import { test } from 'node:test';
import assert from 'node:assert/strict';

// Capacitor 9 plugin proxy'leri thenable'dır. Gerçek @capacitor/core proxy'sini
// native bridge taklidi ile kullanır; Promise assimilation regression'ını yakalar.
test('native MCP ve HTTP proxyleri Promise assimilation olmadan çalışır', async () => {
  const names = ['androidBridge', 'Capacitor', 'WebSocket', 'fetch'];
  const previous = new Map(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const nativeCalls = [];
  const sockets = [];
  let client;

  globalThis.androidBridge = {};
  globalThis.Capacitor = {
    Plugins: {},
    PluginHeaders: [
      { name: 'McpBridge', methods: [
        { name: 'start', rtype: 'promise' },
        { name: 'updateStatus', rtype: 'promise' },
        { name: 'stop', rtype: 'promise' },
        { name: 'addListener', rtype: 'promise' },
      ] },
      { name: 'CapacitorHttp', methods: [{ name: 'request', rtype: 'promise' }] },
    ],
    isNativePlatform: () => true,
    nativePromise: async (plugin, method) => {
      nativeCalls.push({ plugin, method });
      if (plugin === 'CapacitorHttp') {
        return { status: 200, data: { chart: { result: [{ ok: true }] } } };
      }
      return method === 'addListener' ? 1 : { ok: true };
    },
  };
  globalThis.fetch = async () => { throw new Error('native HTTP fetch fallback kullanmamalı'); };
  globalThis.WebSocket = class {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      sockets.push(this);
      queueMicrotask(() => {
        this.readyState = 1;
        this.onopen?.();
      });
    }
    send() {}
    close() { this.readyState = 3; }
  };

  try {
    const { McpBridgeClient, nativeBridge } = await import('../src/mcp-bridge.js');
    const { request } = await import('../src/net.js');

    const nb = await nativeBridge();
    assert.equal(typeof nb?.start, 'function', 'native plugin Promise içinde thenable gibi assimile edilmemeli');
    assert.equal(typeof nb?.addListener, 'function');

    client = new McpBridgeClient({
      getConfig: () => ({ url: 'https://borsam-mcp.workers.dev', token: 'test-token' }),
      handlers: {},
      connectionTimeoutMs: 100,
    });
    await client.connect();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(client.state, 'connected');
    assert.equal(sockets.length, 1);
    assert.match(sockets[0].url, /^wss:\/\/borsam-mcp\.workers\.dev\/ws\/phone\?token=/);

    const response = await request('https://query1.finance.yahoo.com/v8/finance/chart/THYAO.IS');
    assert.equal(response.status, 200);
    assert.equal(response.body.chart.result[0].ok, true);
    assert.ok(nativeCalls.some((call) => call.plugin === 'CapacitorHttp' && call.method === 'request'));
    assert.ok(!nativeCalls.some((call) => call.method === 'then'), 'plugin then metodu native bridge’e çağrılmamalı');
  } finally {
    if (client) await client.disconnect();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
