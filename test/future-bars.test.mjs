// Gelecek bar projeksiyonu (v7.5.2, Worker tarafı): son bardan ileriye en fazla 120 bar
// kabul edilir (senaryo oku); ötesi out_of_range kalır ve validRange veri aralığını korur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTool } from '../src/mcp.js';

const ctxFor = (over = {}) => ({
  role: 'full',
  phoneStatus: async () => ({
    ok: true, connected: true, foreground: true,
    symbol: 'BIST:ASELS', timeframe: 'D', requestedTimeframe: null, barsAvailable: 500,
    activeAsset: { symbol: 'BIST:ASELS', timeframe: 'D', barsAvailable: 500 },
    rttMs: 40, clockSkewMs: 3,
  }),
  phoneCall: async () => ({
    ok: true, verified: true, phoneRenderConfirmed: true, drawn: 1, rendered: 1,
    verification: { verified: true, objectsCreated: 1, objectsPainted: 1, paintedPixels: 90, sameFrame: true },
    symbol: 'BIST:ASELS', timeframe: 'D', barsAvailable: 500, ids: ['d1'], warnings: [],
  }),
  ...over,
});

const call = async (name, args, over) => {
  const res = await runTool(name, args, ctxFor(over));
  const text = res.content?.find((x) => x.type === 'text')?.text ?? '{}';
  return { isError: Boolean(res.isError), body: JSON.parse(text) };
};

test('FUTURE-1: son bardan +16 ileriye bar indeksi telefona ulaşır (reddedilmez)', async () => {
  let sent = null;
  const r = await call('draw_custom_sketch', {
    items: [{ kind: 'arrow', from: { bar: 480, price: 330 }, to: { bar: 515, price: 355 }, label: 'Hedef' }],
  }, {
    phoneCall: async (method, params) => {
      sent = { method, params };
      return {
        ok: true, verified: true, phoneRenderConfirmed: true, drawn: 1, rendered: 1,
        verification: { verified: true, objectsCreated: 1, objectsPainted: 1 },
        symbol: 'BIST:ASELS', timeframe: 'D', barsAvailable: 500, ids: ['d1'], warnings: [],
      };
    },
  });
  assert.equal(r.isError, false, JSON.stringify(r.body));
  assert.ok(sent, 'telefon çağrısı yapılmalı');
  assert.equal(sent.params.items[0].to.bar, 515, 'gelecek bar indeksi telefona aynen gitmeli');
});

test('FUTURE-2: +120 üzeri gelecek hâlâ out_of_range ve validRange veri aralığını korur', async () => {
  const r = await call('draw_custom_sketch', {
    items: [{ kind: 'arrow', from: { bar: 480, price: 330 }, to: { bar: 700, price: 355 }, label: 'Çok uzak' }],
  });
  assert.equal(r.isError, true);
  assert.equal(r.body.code, 'bar_out_of_range');
  assert.equal(r.body.reason, 'out_of_range');
  assert.deepEqual(r.body.validRange, [0, 499]);
  assert.equal(r.body.futureBarsMax, 120);
  assert.equal(r.body.barsAvailable, 500);
});
