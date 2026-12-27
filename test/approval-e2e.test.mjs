import { test } from 'node:test';
import assert from 'node:assert/strict';
import { McpBridgeClient } from '../borsam/src/mcp-bridge.js';
import { PhoneRelay } from '../src/relay-do.js';
import { runTool } from '../src/mcp.js';
import { resetAgentSessions } from '../src/lib/agent.js';

function storageContext() {
  const values = new Map();
  const sockets = [];
  return {
    values,
    sockets,
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, value); },
      async delete(key) { values.delete(key); },
      async setAlarm() {},
      async getAlarm() { return null; },
    },
    getWebSockets() { return sockets; },
    acceptWebSocket(ws) { sockets.push(ws); },
  };
}

function relaySocket(tag, onSend) {
  return {
    meta: { wsTag: tag }, sent: [],
    serializeAttachment(value) { this.meta = value; },
    deserializeAttachment() { return this.meta; },
    send(raw) {
      const message = JSON.parse(raw);
      this.sent.push(message);
      onSend(message);
    },
    close() {},
  };
}

async function waitFor(predicate, message = 'zaman aşımı') {
  for (let i = 0; i < 200; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(message);
}

function bodyOf(result) {
  return JSON.parse(result.content.find((item) => item.type === 'text').text);
}

test('P0 end-to-end: approval_required → app approval → relay correlated applied status', async () => {
  resetAgentSessions();
  const ctx = storageContext();
  const relay = new PhoneRelay(ctx, {});
  let bridge;
  const relayWs = relaySocket('ws-e2e', (message) => {
    // Relay → telefon cmd; gerçek McpBridgeClient.handleMessage yolu kullanılır.
    queueMicrotask(() => bridge.handleMessage(bridgeWs, JSON.stringify(message)));
  });
  ctx.acceptWebSocket(relayWs);
  const bridgeWs = {
    readyState: 1,
    sent: [],
    send(raw) {
      const message = JSON.parse(raw);
      this.sent.push(message);
      // Telefon → relay async reply/result; gerçek PhoneRelay.webSocketMessage yolu.
      queueMicrotask(() => relay.webSocketMessage(relayWs, JSON.stringify(message)));
    },
    close() { this.readyState = 3; },
  };
  let handlerCalls = 0;
  bridge = new McpBridgeClient({
    asyncApproval: true,
    handlers: {
      clear_drawings: async () => {
        handlerCalls += 1;
        return { ok: true, cleared: 2, drawn: 0, rendered: 0 };
      },
    },
    // Worker rolü full iken uygulama approval akışını chart_alert ile sınar.
    getConfig: () => ({ permission: 'chart_alert' }),
    getCommandContext: () => ({ symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D' }),
  });
  const sessionId = 'e2e-session';
  const workerCtx = {
    sessionId,
    role: 'full',
    phoneStatus: async () => ({}),
    phoneCall: async (method, params, timeoutMs) => {
      const response = await relay.fetch(new Request('https://relay.internal/internal/call', {
        method: 'POST',
        body: JSON.stringify({ method, params, timeoutMs, sessionId }),
      }));
      const data = await response.json();
      if (!data.ok) throw new Error(data.error);
      return data.result;
    },
    getProposalResult: async (proposalId) => {
      const response = await relay.fetch(new Request(`https://relay.internal/internal/proposal?proposalId=${encodeURIComponent(proposalId)}&sessionId=${encodeURIComponent(sessionId)}`));
      const data = await response.json();
      if (!data.ok) throw new Error(data.error);
      return data.result;
    },
  };

  const first = bodyOf(await runTool('clear_drawings', {}, workerCtx));
  assert.equal(first.status, 'approval_required');
  assert.equal(first.mutationApplied, false);
  assert.equal(first.render.status, 'pending_approval');
  assert.equal(first.meta.newDraw, false);
  assert.equal(handlerCalls, 0, 'onay öncesi handler çalışmamalı');
  const proposalId = first.proposalId;
  assert.ok(proposalId);
  await waitFor(() => ctx.values.get('proposalResults')?.some((row) => row.proposalId === proposalId));

  const approved = await bridge.approveProposal(proposalId, { scopeKey: 'BIST:THYAO#D' });
  assert.equal(approved.status, 'applied');
  assert.equal(handlerCalls, 1);
  await waitFor(() => ctx.values.get('proposalResults')?.find((row) => row.proposalId === proposalId)?.status === 'applied');

  const final = bodyOf(await runTool('get_proposal_status', { proposalId }, workerCtx));
  assert.equal(final.status, 'applied');
  assert.equal(final.mutationApplied, true);
  assert.equal(final.meta.proposalStatus, true);
  assert.equal(final.meta.newDraw, false);
  assert.equal(handlerCalls, 1, 'status polling ikinci mutation üretmemeli');
});

test('P0 end-to-end: expiry and socket close never produce a mutation', async () => {
  resetAgentSessions();
  const ctx = storageContext();
  const relay = new PhoneRelay(ctx, {});
  let bridge;
  const relayWs = relaySocket('ws-e2e-close', (message) => {
    queueMicrotask(() => bridge.handleMessage(bridgeWs, JSON.stringify(message)));
  });
  ctx.acceptWebSocket(relayWs);
  const bridgeWs = {
    readyState: 1,
    sent: [],
    send(raw) { queueMicrotask(() => relay.webSocketMessage(relayWs, raw)); },
    close() { this.readyState = 3; },
  };
  let handlerCalls = 0;
  bridge = new McpBridgeClient({
    asyncApproval: true,
    handlers: { clear_drawings: async () => { handlerCalls += 1; return { ok: true }; } },
    getConfig: () => ({ permission: 'chart_alert' }),
    getCommandContext: () => ({ symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D' }),
  });
  const sessionId = 'e2e-close-session';
  const response = await relay.fetch(new Request('https://relay.internal/internal/call', {
    method: 'POST',
    body: JSON.stringify({ method: 'clear_drawings', params: {}, timeoutMs: 5000, sessionId }),
  }));
  const first = await response.json();
  assert.equal(first.result.status, 'approval_required');
  const proposalId = first.result.proposalId;
  bridgeWs.close();
  await relay.webSocketClose(relayWs);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(handlerCalls, 0);
  const rows = ctx.values.get('proposalResults') ?? [];
  const closed = rows.find((row) => row.proposalId === proposalId);
  assert.equal(closed?.status, 'cancelled');
  assert.equal(closed?.result?.mutationApplied, false);
  assert.equal(handlerCalls, 0, 'socket kapanması mutation üretmemeli');
});

test('P0 relay expires an unapproved proposal at TTL without executing it', async () => {
  const ctx = storageContext();
  const relay = new PhoneRelay(ctx, {});
  let bridge;
  const relayWs = relaySocket('ws-e2e-expiry', (message) => {
    queueMicrotask(() => bridge.handleMessage(bridgeWs, JSON.stringify(message)));
  });
  ctx.acceptWebSocket(relayWs);
  const bridgeWs = {
    readyState: 1,
    send(raw) { queueMicrotask(() => relay.webSocketMessage(relayWs, raw)); },
    close() { this.readyState = 3; },
  };
  let handlerCalls = 0;
  bridge = new McpBridgeClient({
    asyncApproval: true,
    handlers: { clear_drawings: async () => { handlerCalls += 1; return { ok: true }; } },
    getConfig: () => ({ permission: 'chart_alert' }),
    getCommandContext: () => ({ symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D' }),
  });
  const response = await relay.fetch(new Request('https://relay.internal/internal/call', {
    method: 'POST',
    body: JSON.stringify({ method: 'clear_drawings', params: {}, timeoutMs: 5000, sessionId: 'e2e-expiry-session' }),
  }));
  const first = await response.json();
  const proposalId = first.result.proposalId;
  const rows = ctx.values.get('proposalResults') ?? [];
  const row = rows.find((item) => item.proposalId === proposalId);
  assert.ok(row);
  row.expiresAt = Date.now() - 1;
  await ctx.storage.put('proposalResults', rows);
  const expiredResponse = await relay.fetch(new Request(`https://relay.internal/internal/proposal?proposalId=${proposalId}&sessionId=e2e-expiry-session`));
  const expired = await expiredResponse.json();
  assert.equal(expired.status, 'expired');
  assert.equal(expired.mutationApplied, false);
  assert.equal(expired.result.reason, 'proposal_expired');
  assert.equal(handlerCalls, 0);
});
