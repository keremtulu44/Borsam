// v7.7 worker uçları: /api/status, /api/candles ETag, TV beslemesi,
// kullanıcı durumu yedeği (P2-11) ve kaçırılmış alarm olayları (P2-12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { WORKER_VERSION, APP_BUILD } from '../src/lib/version.js';

function makeYahooJson(n = 120, base = 200, drift = 0.5) {
  const now = Math.floor(Date.now() / 1000);
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < n; i++) {
    ts.push(now - (n - i) * 86400);
    const cl = +(base + i * drift + Math.sin(i / 4) * 3.5).toFixed(2);
    o.push(+(cl - 0.6).toFixed(2)); h.push(+(cl + 2.2).toFixed(2)); l.push(+(cl - 2.0).toFixed(2));
    c.push(cl); v.push(200_000 + (i % 6 === 0 ? 350_000 : 10_000));
  }
  return {
    chart: { result: [{ meta: { currency: 'TRY', regularMarketPrice: c[n - 1], previousClose: c[n - 2] }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }], error: null },
  };
}

function makeEnv({ tvFeed = null } = {}) {
  const store = new Map();
  const stub = {
    async fetch(urlOrReq, init = {}) {
      const u = String(urlOrReq?.url ?? urlOrReq);
      const method = (init.method ?? urlOrReq?.method ?? 'GET').toUpperCase();
      if (u.includes('/internal/status')) {
        return Response.json({ phoneConnected: false, phoneForeground: false });
      }
      if (u.includes('/internal/user-state')) {
        if (method === 'PUT') {
          const body = JSON.parse(init.body);
          const state = { blob: body.blob, updatedAt: new Date().toISOString() };
          store.set('userState', state);
          return Response.json({ ok: true, updatedAt: state.updatedAt });
        }
        return Response.json({ ok: true, state: store.get('userState') ?? null });
      }
      if (u.includes('/internal/alarm-events/ack')) {
        store.delete('alarmEvents');
        return Response.json({ ok: true });
      }
      if (u.includes('/internal/alarm-events')) {
        return Response.json({ ok: true, events: store.get('alarmEvents') ?? [] });
      }
      return Response.json({ ok: true });
    },
  };
  return {
    store,
    env: {
      MCP_TOKEN: 'secret-full-123',
      READONLY_TOKEN: 'secret-ro-456',
      PHONE_RELAY: { idFromName: () => 'id1', get: () => stub },
      FETCH_FN: async () => makeYahooJson(),
      ...(tvFeed ? { TV_CHARTDATA_URL: tvFeed } : {}),
    },
  };
}

const RO = { Authorization: 'Bearer secret-ro-456' };
const FULL = { Authorization: 'Bearer secret-full-123' };
const call = (env, path, opts = {}) => worker.fetch(new Request(`https://borsam-mcp.workers.dev${path}`, opts), env);

test('v7.7 /api/status: sürüm + BIST seans durumu taşır', async () => {
  const { env } = makeEnv();
  const res = await call(env, '/api/status', { headers: RO });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.version, WORKER_VERSION);
  assert.equal(body.build, APP_BUILD);
  assert.equal(body.minCompatAppVersion, '7.0');
  assert.ok(body.bist && typeof body.bist.open === 'boolean');
});

test('v7.7 /api/candles ETag: ikinci istek 304 alır (P2-13)', async () => {
  const { env } = makeEnv();
  const r1 = await call(env, '/api/candles/BIST%3ATHYAO?tf=D&limit=30', { headers: RO });
  assert.equal(r1.status, 200);
  const etag = r1.headers.get('etag');
  assert.ok(etag, 'ETag başlığı olmalı');
  const first = await r1.json();
  assert.ok((first.data?.candles ?? first.candles).length > 0);
  const r2 = await call(env, '/api/candles/BIST%3ATHYAO?tf=D&limit=30', { headers: { ...RO, 'If-None-Match': etag } });
  assert.equal(r2.status, 304);
});

test('v7.7 /api/user-state: PUT yalnız tam token, GET her rolde (P2-11)', async () => {
  const { env } = makeEnv();
  const blob = { v: 1, watch: ['BIST:THYAO'], alerts: [], settings: { theme: 'dark' } };

  const denied = await call(env, '/api/user-state', {
    method: 'PUT', headers: { ...RO, 'Content-Type': 'application/json' }, body: JSON.stringify({ blob }),
  });
  assert.equal(denied.status, 403);

  const put = await call(env, '/api/user-state', {
    method: 'PUT', headers: { ...FULL, 'Content-Type': 'application/json' }, body: JSON.stringify({ blob }),
  });
  assert.equal(put.status, 200);
  assert.equal((await put.json()).ok, true);

  const got = await call(env, '/api/user-state', { headers: RO });
  assert.equal(got.status, 200);
  const gotBody = await got.json();
  assert.deepEqual(gotBody.state.blob.watch, ['BIST:THYAO']);
  assert.equal(gotBody.state.blob.settings.theme, 'dark');
});

test('v7.7 /api/user-state: diziler ve gizli bağlantı alanları kaydedilmez', async () => {
  const { env, store } = makeEnv();
  const sensitive = await call(env, '/api/user-state', {
    method: 'PUT', headers: { ...FULL, 'Content-Type': 'application/json' },
    body: JSON.stringify({ blob: { settings: { theme: 'dark', key: 'secret' } } }),
  });
  assert.equal(sensitive.status, 400);
  const array = await call(env, '/api/user-state', {
    method: 'PUT', headers: { ...FULL, 'Content-Type': 'application/json' },
    body: JSON.stringify({ blob: [] }),
  });
  assert.equal(array.status, 400);
  assert.equal(store.has('userState'), false);
});

test('v7.7 /api/alarms/events + ack: olay listesi ve tam-token onayı (P2-12)', async () => {
  const { env, store } = makeEnv();
  store.set('alarmEvents', [{ id: 'a1', assetId: 'BIST:THYAO', condition: 'above', price: 300, seenPrice: 305, at: new Date().toISOString() }]);

  const res = await call(env, '/api/alarms/events', { headers: RO });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.events.length, 1);
  assert.equal(body.events[0].assetId, 'BIST:THYAO');

  const denied = await call(env, '/api/alarms/ack', { method: 'POST', headers: RO, body: '{}' });
  assert.equal(denied.status, 403);

  const ack = await call(env, '/api/alarms/ack', { method: 'POST', headers: FULL, body: '{}' });
  assert.equal(ack.status, 200);
  const after = await (await call(env, '/api/alarms/events', { headers: FULL })).json();
  assert.equal(after.events.length, 0);
});

test('v7.7 /api/tv/candles: TV_CHARTDATA_URL yoksa 503 tv_not_configured', async () => {
  const { env } = makeEnv();
  const res = await call(env, '/api/tv/candles/BIST%3ATHYAO?tf=D&limit=10', { headers: RO });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, 'tv_not_configured');
});

test('v7.7 TV beslemesi: kota scanner\'dan, mumlar UDF\'ten + ETag 304', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('scanner.tradingview.com')) {
      return Response.json({ data: [{ s: 'BIST:THYAO', d: [210.5, 1.25, 208, 212, 207, 12345] }] });
    }
    if (u.includes('tv.test/chartdata')) {
      const t = [1719777600, 1719864000, 1719950400];
      return Response.json({ s: 'ok', t, o: [200, 202, 205], h: [203, 206, 211], l: [199, 201, 204], c: [202, 205, 210.5], v: [100, 110, 120] });
    }
    return prevFetch(url);
  };
  try {
    const { env } = makeEnv({ tvFeed: 'https://tv.test/chartdata' });

    const quoteRes = await call(env, '/api/tv/quote/BIST%3ATHYAO', { headers: RO });
    assert.equal(quoteRes.status, 200);
    const q = await quoteRes.json();
    assert.equal(q.data.price, 210.5);
    assert.equal(q.data.changePct, 1.25);
    assert.equal(q.data.source, 'tradingview');

    const candlesRes = await call(env, '/api/tv/candles/BIST%3ATHYAO?tf=D&limit=3', { headers: RO });
    assert.equal(candlesRes.status, 200);
    const cb = await candlesRes.json();
    assert.equal(cb.data.candles.length, 3);
    assert.equal(cb.data.candles[0].time, 1719777600 * 1000);
    assert.equal(cb.data.candles.at(-1).close, 210.5);
    const etag = candlesRes.headers.get('etag');
    assert.ok(etag);

    const again = await call(env, '/api/tv/candles/BIST%3ATHYAO?tf=D&limit=3', { headers: { ...RO, 'If-None-Match': etag } });
    assert.equal(again.status, 304);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
