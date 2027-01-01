import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhoneRelay } from '../src/relay-do.js';

function makeContext() {
  const store = new Map();
  let alarm = null;
  const ctx = {
    storage: {
      async get(key) { return store.get(key); },
      async put(key, value) { store.set(key, value); },
      async delete(key) { store.delete(key); },
      async setAlarm(value) { alarm = value; },
      async getAlarm() { return alarm; },
    },
    getWebSockets() { return []; },
  };
  return { ctx, store, alarm: () => alarm };
}

function socketFor(wsTag) {
  return {
    deserializeAttachment() { return { wsTag }; },
    send() {},
    close() {},
  };
}

const row = (id, wsTag, expiresAt) => ({
  id, wsTag, method: 'get_watchlist', sessionId: 'hibernation-test', expiresAt,
});

test('persistPending with an empty memory map preserves live SQLite rows', async () => {
  const { ctx, store } = makeContext();
  const now = Date.now();
  await store.set('pendingCalls', [
    row('r_live', 'ws_live', now + 60_000),
    row('r_expired', 'ws_expired', now - 1_000),
  ]);
  const relay = new PhoneRelay(ctx, {});
  await relay.persistPending();
  assert.deepEqual((await store.get('pendingCalls')).map((item) => item.id), ['r_live']);
});

test('DO alarm restores live SQLite pending rows and removes only expired rows', async () => {
  const { ctx, store, alarm } = makeContext();
  const now = Date.now();
  const liveAt = now + 60_000;
  await store.set('pendingCalls', [
    row('r_live', 'ws_live', liveAt),
    row('r_expired', 'ws_expired', now - 1_000),
  ]);
  const relay = new PhoneRelay(ctx, {});
  await relay.alarm();

  const saved = await store.get('pendingCalls');
  assert.deepEqual(saved.map((item) => item.id), ['r_live']);
  assert.equal(relay.pending.has('r_live'), true);
  assert.equal(relay.pending.has('r_expired'), false);
  assert.ok(alarm() >= liveAt, 'canlı kaydın TTL’i için yeni DO alarmı kurulmalı');
});

test('socket close and single RPC cleanup preserve other durable rows after hibernation', async () => {
  const { ctx, store } = makeContext();
  const expiresAt = Date.now() + 60_000;
  await store.set('pendingCalls', [
    row('r_keep', 'ws_keep', expiresAt),
    row('r_drop', 'ws_drop', expiresAt + 1_000),
  ]);
  const relay = new PhoneRelay(ctx, {});

  await relay.dropPending('r_drop');
  assert.deepEqual((await store.get('pendingCalls')).map((item) => item.id), ['r_keep']);
  assert.equal(relay.pending.get('r_keep')?.restored, true);
  await relay.persistPending(relay.pendingRows());
  assert.deepEqual((await store.get('pendingCalls')).map((item) => item.id), ['r_keep']);

  await store.set('pendingCalls', [row('r_socket_keep', 'ws_socket', expiresAt + 2_000)]);
  const fresh = new PhoneRelay(ctx, {});
  await fresh.webSocketClose(socketFor('ws_unrelated'));
  assert.deepEqual((await store.get('pendingCalls')).map((item) => item.id), ['r_socket_keep']);
  assert.equal(fresh.pending.get('r_socket_keep')?.restored, true);
});

test('restored RPC reply cannot invent a result or erase durable evidence', async () => {
  const { ctx, store } = makeContext();
  const expiresAt = Date.now() + 60_000;
  await store.set('pendingCalls', [
    row('r_first', 'ws_first', expiresAt),
    row('r_second', 'ws_second', expiresAt + 1_000),
  ]);
  const relay = new PhoneRelay(ctx, {});
  await relay.hydratePending();
  assert.equal(relay.pending.size, 2);

  await relay.webSocketMessage(socketFor('ws_first'), JSON.stringify({
    type: 'reply', id: 'r_first', ok: true, result: { watchlist: [] },
  }));

  const saved = await store.get('pendingCalls');
  assert.deepEqual(saved.map((item) => item.id), ['r_first', 'r_second']);
  assert.equal(relay.pending.has('r_first'), true);
  assert.equal(relay.pending.has('r_second'), true);
});
