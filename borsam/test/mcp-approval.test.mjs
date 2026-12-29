import { test } from 'node:test';
import assert from 'node:assert/strict';
import { McpBridgeClient } from '../src/mcp-bridge.js';
import { DrawingTransactionManager } from '../src/drawing-transaction.js';
import {
  APPROVAL_PROTOCOL_VERSION, approveProposal, createProposal, requestApproval,
} from '../../shared/approval-contract.js';

function fakeWs() {
  const sent = [];
  return { readyState: 1, sent, send(raw) { sent.push(JSON.parse(raw)); } };
}

function makeClient(handlers, options = {}) {
  const ws = fakeWs();
  const client = new McpBridgeClient({
    asyncApproval: true,
    getConfig: () => ({ permission: 'chart_alert' }),
    getCommandContext: () => ({ symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D' }),
    handlers,
    ...options,
  });
  return { client, ws };
}

const command = (id = 'r1', method = 'draw_layer', params = { layer: 'trend' }) => JSON.stringify({ type: 'cmd', id, method, params });

test('MCP fallback scope canonicalizes short BIST and FX symbols', () => {
  const bist = new McpBridgeClient({ getCommandContext: () => ({ symbol: 'THYAO', timeframe: '1D' }) });
  const fx = new McpBridgeClient({ getCommandContext: () => ({ symbol: 'USDTRY', timeframe: '240' }) });
  const legacy = new McpBridgeClient({ getCommandContext: () => ({ symbol: 'USDTRY', timeframe: 'D', scopeKey: 'FX_USDTRY#1D' }) });
  assert.equal(bist.currentScopeKey(), 'BIST:THYAO#D');
  assert.equal(fx.currentScopeKey(), 'FX:USDTRY#240');
  assert.equal(legacy.currentScopeKey(), 'FX:USDTRY#D');
});

// v7.9 onay politikası: Tam Kontrol (full) profili ajanın kendi başına uygulaması
// demektir; onay kartı açılmaz. Gezinme komutları (hisse/zaman dilimi) ise tüm
// profillerde onay istemez — yalnızca gerçek mutasyonlar onay kartına düşer.
test('Tam Kontrol (full): ajan mutation komutunu onay beklemeden uygular', async () => {
  let calls = 0;
  let proposalCards = 0;
  const { client, ws } = makeClient({
    draw_layer: async () => { calls += 1; return { ok: true, drawn: 1 }; },
  }, {
    getConfig: () => ({ permission: 'full' }),
    requireApprovalHandshake: true,
    onProposal: () => { proposalCards += 1; },
  });
  await client.handleMessage(ws, JSON.stringify({ type: 'capabilities', approvalProtocol: APPROVAL_PROTOCOL_VERSION }));
  await client.handleMessage(ws, command());
  assert.equal(calls, 1, 'Tam Kontrol profilinde komut doğrudan çalışmalı');
  assert.equal(proposalCards, 0, 'onay kartı açılmamalı');
  assert.equal(client.listProposals().length, 0);
  assert.equal(ws.sent[0].ok, true);
  assert.equal(ws.sent[0].result.drawn, 1);
});

test('gezinme: open_asset / set_viewport hiçbir profilde onay kartı açmaz', async () => {
  for (const permission of ['chart_alert', 'readonly', 'full']) {
    let proposalCards = 0;
    let applied = 0;
    const handlers = {
      open_asset: async (p) => { applied += 1; return { ok: true, symbol: p.symbol, timeframe: p.timeframe ?? 'D', timeframeApplied: true }; },
      set_viewport: async () => { applied += 1; return { ok: true }; },
    };
    const { client, ws } = makeClient(handlers, {
      getConfig: () => ({ permission }),
      onProposal: () => { proposalCards += 1; },
    });
    await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: 'nav1', method: 'open_asset', params: { symbol: 'BIST:THYAO', timeframe: '15' } }));
    const navAllowed = permission !== 'readonly';
    if (navAllowed) {
      assert.equal(proposalCards, 0, `${permission}: open_asset onay istememeli`);
      assert.equal(applied, 1, `${permission}: open_asset doğrudan uygulanmalı`);
      assert.equal(ws.sent.at(-1).ok, true);
      assert.equal(ws.sent.at(-1).result.timeframeApplied, true);
    } else {
      assert.equal(ws.sent.at(-1).ok, false, 'salt okunur profilde gezinme reddedilmeli');
      assert.equal(applied, 0);
    }
  }
});

test('full profile still fails closed for an unknown MCP method', async () => {
  let calls = 0;
  const { client, ws } = makeClient({
    draw_layer: async () => { calls += 1; return { ok: true }; },
  }, { getConfig: () => ({ permission: 'full' }) });
  await client.handleMessage(ws, command('unknown', 'not_a_real_method', {}));
  assert.equal(calls, 0);
  assert.equal(ws.sent[0].ok, false);
  assert.match(ws.sent[0].error, /Desteklenmeyen komut/);
  assert.equal(client.listProposals().length, 0);
});

test('MCP approval checks scope, executes once and correlates async result', async () => {
  let calls = 0;
  const { client, ws } = makeClient({ draw_layer: async () => { calls += 1; return { ok: true, drawn: 1, rendered: 1, verified: true }; } });
  await client.handleMessage(ws, command());
  const pending = ws.sent[0].result;
  await assert.rejects(() => client.approveProposal(pending.proposalId, { scopeKey: 'BIST:GARAN#D' }), /kapsam/i);
  assert.equal(calls, 0);
  const applied = await client.approveProposal(pending.proposalId, { scopeKey: 'BIST:THYAO#D' });
  assert.equal(applied.status, 'applied');
  assert.equal(calls, 1);
  const event = ws.sent.find((message) => message.type === 'proposal:result');
  assert.equal(event.commandId, 'r1');
  assert.equal(event.proposalId, pending.proposalId);
  assert.equal(event.result.status, 'applied');
  assert.equal(event.result.mutationApplied, true);
  await client.handleMessage(ws, command());
  assert.equal(calls, 1, 'aynı commandId ikinci mutation üretmemeli');
});

test('MCP approved handler uses the injected transaction boundary', async () => {
  let calls = 0;
  let transactionOptions = null;
  const transactionManager = {
    async execute(options) {
      transactionOptions = options;
      const report = await options.apply({ transactionId: 'tx_mcp' });
      return { status: 'applied', report };
    },
  };
  const { client, ws } = makeClient({ draw_layer: async () => { calls += 1; return { ok: true, drawn: 1, rendered: 1 }; } }, {
    transactionManager,
    getTransactionOptions: async () => ({ scopeKey: 'BIST:THYAO#D', requestScopeKey: 'BIST:THYAO#D' }),
  });
  await client.handleMessage(ws, command('tx-rpc'));
  const pending = ws.sent[0].result;
  assert.equal(calls, 0);
  const applied = await client.approveProposal(pending.proposalId, { scopeKey: 'BIST:THYAO#D' });
  assert.equal(applied.status, 'applied');
  assert.equal(calls, 1);
  assert.equal(transactionOptions.source, 'mcp');
  assert.equal(transactionOptions.proposal.id, pending.proposalId);
  assert.equal(transactionOptions.requestScopeKey, 'BIST:THYAO#D');
  assert.equal(applied.result.report.rendered, 1);
});

test('MCP async unsupported and missing handshake fail closed without handler', async () => {
  let calls = 0;
  const handlers = { draw_layer: async () => { calls += 1; return { ok: true }; } };
  const unsupported = makeClient(handlers, { asyncApproval: false });
  await unsupported.client.handleMessage(unsupported.ws, command('u1'));
  assert.match(unsupported.ws.sent[0].error, /approval_unsupported/);
  const handshake = makeClient(handlers, { requireApprovalHandshake: true });
  await handshake.client.handleMessage(handshake.ws, command('h1'));
  assert.match(handshake.ws.sent[0].error, /approval_unsupported/);
  await handshake.client.handleMessage(handshake.ws, JSON.stringify({ type: 'capabilities', approvalProtocol: APPROVAL_PROTOCOL_VERSION }));
  await handshake.client.handleMessage(handshake.ws, command('h2'));
  assert.equal(handshake.ws.sent.at(-1).result.status, 'approval_required');
  assert.equal(calls, 0);
});

test('MCP read-only command stays direct and rejection has no mutation flag', async () => {
  let calls = 0;
  const { client, ws } = makeClient({
    get_watchlist: async () => { calls += 1; return { ok: true, watchlist: [] }; },
    draw_layer: async () => { calls += 1; return { ok: true }; },
  });
  await client.handleMessage(ws, command('read', 'get_watchlist', {}));
  assert.equal(ws.sent[0].result.ok, true);
  assert.equal(calls, 1);
  await client.handleMessage(ws, command('reject', 'draw_layer', {}));
  const pending = ws.sent.at(-1).result;
  client.rejectProposal(pending.proposalId, 'test');
  const event = ws.sent.find((message) => message.type === 'proposal:result');
  assert.equal(event.result.status, 'rejected');
  assert.equal(event.result.proposalId, pending.proposalId);
  assert.equal(event.result.mutationApplied, false);
  assert.equal(calls, 1);
});

test('MCP timeout waits for a late handler mutation before transaction rollback', async () => {
  const operations = [{ method: 'draw_layer', params: { layer: 'trend' }, scopeKey: 'BIST:THYAO#D' }];
  const now = 1_800_000_000_000;
  const draft = createProposal({
    id: 'pr_timeout', source: 'mcp', operations, scopeKey: 'BIST:THYAO#D', now,
  });
  const waiting = requestApproval(draft, { now });
  const proposal = approveProposal(waiting, { now: now + 1, approvalHash: waiting.approvalHash });
  let drawings = [{ id: 'old', type: 'box' }];
  let restores = 0;
  const manager = new DrawingTransactionManager({
    capture: async () => ({ scopeKey: 'BIST:THYAO#D', drawings: structuredClone(drawings), owned: {} }),
    restore: async (_scope, snapshot) => { restores += 1; drawings = structuredClone(snapshot.drawings); },
    persist: async () => {},
    getScope: () => 'BIST:THYAO#D',
    idFactory: () => 'tx_timeout',
    now: () => now + 2,
  });
  const { client } = makeClient({
    draw_layer: async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      drawings = [...drawings, { id: 'late', type: 'box' }];
      return { ok: true, drawn: 1, rendered: 1 };
    },
  }, {
    commandTimeoutMs: 5,
    transactionManager: manager,
    getTransactionOptions: async () => ({ scopeKey: 'BIST:THYAO#D', requestScopeKey: 'BIST:THYAO#D' }),
  });
  await assert.rejects(() => client.executeApprovedOperations(operations, { proposal, source: 'mcp' }), /zaman aşımı/i);
  assert.equal(restores, 1);
  assert.deepEqual(drawings, [{ id: 'old', type: 'box' }]);
});
