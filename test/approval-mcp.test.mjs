import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PhoneRelay } from '../src/relay-do.js';
import { runTool, MCP_TOOLS } from '../src/mcp.js';

function doContext() {
  const store = new Map();
  const sockets = [];
  return {
    sockets,
    storage: {
      async get(key) { return store.get(key); },
      async put(key, value) { store.set(key, value); },
      async delete(key) { store.delete(key); },
      async setAlarm() {},
      async getAlarm() { return null; },
    },
    getWebSockets() { return sockets; },
    acceptWebSocket(ws) { sockets.push(ws); },
  };
}

function socket(tag) {
  return {
    meta: { wsTag: tag }, sent: [],
    serializeAttachment(value) { this.meta = value; },
    deserializeAttachment() { return this.meta; },
    send(raw) { this.sent.push(JSON.parse(raw)); },
    close() {},
  };
}

async function waitFor(predicate) {
  for (let i = 0; i < 100; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('zaman aşımı');
}

function internalCall(relay, sessionId = 'session-a') {
  return relay.fetch(new Request('https://relay.internal/internal/call', {
    method: 'POST', body: JSON.stringify({ method: 'draw_layer', params: { layer: 'trend' }, sessionId, timeoutMs: 5000 }),
  }));
}

test('relay closes pending on approval_required and stores correlated async result', async () => {
  const ctx = doContext();
  const relay = new PhoneRelay(ctx, {});
  const ws = socket('ws-a');
  ctx.acceptWebSocket(ws);
  const responsePromise = internalCall(relay);
  await waitFor(() => ws.sent.some((message) => message.type === 'cmd'));
  const cmd = ws.sent.find((message) => message.type === 'cmd');
  const pending = {
    status: 'approval_required', proposalId: 'pr_relay', commandId: cmd.id,
    mutationApplied: false, expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  await relay.webSocketMessage(ws, JSON.stringify({ type: 'reply', id: cmd.id, ok: true, result: pending }));
  const first = await (await responsePromise).json();
  assert.equal(first.result.status, 'approval_required');
  assert.equal((await ctx.storage.get('pendingCalls') ?? []).length, 0);

  const wrongSession = await relay.fetch(new Request('https://relay.internal/internal/proposal?proposalId=pr_relay&sessionId=other'));
  assert.equal(wrongSession.status, 404);
  const wrongSocket = socket('ws-b');
  await relay.webSocketMessage(wrongSocket, JSON.stringify({
    type: 'proposal:result', proposalId: 'pr_relay', commandId: cmd.id,
    result: { ...pending, status: 'applied', mutationApplied: true },
  }));
  assert.equal((await ctx.storage.get('proposalResults')).find((row) => row.proposalId === 'pr_relay').status, 'approval_required');

  await relay.webSocketMessage(ws, JSON.stringify({
    type: 'proposal:result', proposalId: 'pr_relay', commandId: cmd.id,
    result: { ...pending, status: 'applied', mutationApplied: true, result: { ok: true, drawn: 1 } },
  }));
  const final = await (await relay.fetch(new Request('https://relay.internal/internal/proposal?proposalId=pr_relay&sessionId=session-a'))).json();
  assert.equal(final.status, 'applied');
  assert.equal(final.mutationApplied, true);
  assert.equal(final.result.result.drawn, 1);
});

test('Worker pending proposal is not a draw success, dedupe result or remembered result', async () => {
  let calls = 0;
  const payload = {
    status: 'approval_required', proposalId: 'pr_worker', commandId: 'r_worker',
    mutationApplied: false, expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const ctx = {
    sessionId: 'worker-session',
    phoneCall: async () => { calls += 1; return payload; },
    phoneStatus: async () => ({}),
  };
  const first = await runTool('open_asset', { symbol: 'BIST:THYAO' }, ctx);
  const body = JSON.parse(first.content.find((item) => item.type === 'text').text);
  assert.equal(body.status, 'approval_required');
  assert.equal(body.mutationApplied, false);
  assert.equal(body.newDraw, false);
  assert.equal(body.render.status, 'pending_approval');
  assert.equal(body.meta.newDraw, false);
  assert.equal(calls, 1);
  await runTool('open_asset', { symbol: 'BIST:THYAO' }, ctx);
  assert.equal(calls, 2, 'pending proposalrememberResult/dedupe nedeniyle tekrar cache’lenmemeli');
  assert.ok(MCP_TOOLS.some((tool) => tool.name === 'get_proposal_status' && tool.mutating === false));
});
