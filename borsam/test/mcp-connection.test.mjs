import { test } from 'node:test';
import assert from 'node:assert/strict';
import { McpBridgeClient } from '../src/mcp-bridge.js';

function withFakeWebSocket(run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
  const sockets = [];
  globalThis.WebSocket = class {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      sockets.push(this);
    }
    send() {}
    close() { this.readyState = 3; }
  };
  return run(sockets).finally(() => {
    if (previous) Object.defineProperty(globalThis, 'WebSocket', previous);
    else delete globalThis.WebSocket;
  });
}

const config = () => ({ url: 'https://borsam-mcp.workers.dev', token: 'test-token' });

test('WebSocket open gelmezse connecting sonsuz kalmaz; görünür timeout ve kontrollü retry oluşur', async () => {
  await withFakeWebSocket(async (sockets) => {
    const client = new McpBridgeClient({
      getConfig: config,
      handlers: {},
      connectionTimeoutMs: 20,
      nativeBridgeTimeoutMs: 5,
    });
    try {
      await client.connect();
      assert.equal(sockets.length, 1);
      assert.equal(client.state, 'connecting');
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.equal(client.connecting, false);
      assert.match(client.lastError, /zaman aşımı/);
      assert.equal(client.wantOpen, true);
      assert.ok(client.retryTimer, 'kontrollü yeniden deneme zamanlayıcısı olmalı');
    } finally {
      await client.disconnect();
    }
  });
});

test('eski soketin close olayı yeni soketin bağlantı durumunu değiştirmez', async () => {
  await withFakeWebSocket(async (sockets) => {
    const client = new McpBridgeClient({
      getConfig: config,
      handlers: {},
      connectionTimeoutMs: 1_000,
      nativeBridgeTimeoutMs: 5,
    });
    try {
      await client.connect();
      const first = sockets[0];
      await client.disconnect();
      await client.connect();
      const second = sockets[1];
      assert.notEqual(first, second);
      first.onclose?.({ code: 1006 });
      assert.equal(client.ws, second);
      assert.equal(client.state, 'connecting');
      assert.equal(client.retryTimer, null);
    } finally {
      await client.disconnect();
    }
  });
});
