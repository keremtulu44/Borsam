import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalProposalPayload,
} from '../shared/approval-contract.js';
import { PhoneRelay } from '../src/relay-do.js';
import { MCP_TOOLS, MCP_TOOLS_PUBLIC, runTool } from '../src/mcp.js';
import { annotationsFor, resetAgentSessions } from '../src/lib/agent.js';

const bodyOf = (result) => JSON.parse(result.content.find((item) => item.type === 'text').text);

function relayContext() {
  const values = new Map();
  const alarms = [];
  return {
    values,
    alarms,
    ctx: {
      storage: {
        async get(key) { return values.get(key); },
        async put(key, value) { values.set(key, value); },
        async delete(key) { values.delete(key); },
        async setAlarm(value) { alarms.push(value); values.set('alarm', value); },
        async getAlarm() { return values.get('alarm') ?? null; },
      },
      getWebSockets() { return []; },
    },
  };
}

function proposal(id = 'pr_hardening', status = 'applied', mutationApplied = true) {
  return {
    proposalId: id, commandId: 'cmd_hardening', status, mutationApplied,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
}

test('telefon salt-okunur araçları readOnlyHint taşır; bilinmeyen araç fail-closeddır', () => {
  const readOnly = [
    'get_phone_status', 'get_proposal_status', 'list_drawings', 'capture_chart_image',
    'get_chart_state', 'get_pine_output', 'get_watchlist',
  ];
  for (const name of readOnly) {
    const tool = MCP_TOOLS_PUBLIC.find((item) => item.name === name);
    assert.ok(tool, name);
    assert.equal(tool.annotations.readOnlyHint, true, name);
    assert.equal(MCP_TOOLS.find((item) => item.name === name).mutating, false, name);
  }
  for (const name of ['open_asset', 'draw_layer', 'clear_drawings', 'run_pine']) {
    assert.equal(MCP_TOOLS_PUBLIC.find((item) => item.name === name).annotations.readOnlyHint, false, name);
  }
  assert.equal(annotationsFor({ name: 'future_phone_method', group: 'phone' }).readOnlyHint, false);
});

test('reddedilen/iptal edilen/süresi dolan/geri alınan proposal başarı zarfı üretmez', async () => {
  for (const status of ['rejected', 'cancelled', 'expired', 'rolled_back']) {
    resetAgentSessions();
    const payload = proposal('pr_terminal', status, false);
    const result = await runTool('get_proposal_status', { proposalId: payload.proposalId }, {
      sessionId: `terminal-${status}`,
      getProposalResult: async () => payload,
    });
    const body = bodyOf(result);
    assert.equal(result.isError, true, status);
    assert.equal(body.ok, false, status);
    assert.equal(body.status, status, status);
    assert.equal(body.mutationApplied, false, status);
    assert.equal(body.errorInfo.code, `proposal_${status}`, status);
    assert.ok(body.error, status);
  }
});

test('nested relay zarfında mutation/status çelişkisi fail-closeddır', async () => {
  resetAgentSessions();
  const conflicting = {
    ok: true,
    ...proposal('pr_nested', 'applied', true),
    result: proposal('pr_nested', 'applied', false),
  };
  const canonical = canonicalProposalPayload(conflicting);
  assert.equal(canonical.proposalError, 'proposal_mutation_unconfirmed');
  const result = await runTool('get_proposal_status', { proposalId: 'pr_nested' }, {
    sessionId: 'nested-conflict',
    getProposalResult: async () => conflicting,
  });
  const body = bodyOf(result);
  assert.equal(result.isError, true);
  assert.equal(body.ok, false);
  assert.equal(body.code, 'proposal_mutation_unconfirmed');
  assert.equal(body.mutationApplied, false);
});

test('tutarlı applied proposal hâlâ korelasyonlu başarı olarak okunur', async () => {
  resetAgentSessions();
  const payload = {
    ...proposal('pr_applied', 'applied', true),
    result: { ok: true, drawn: 1, rendered: 1 },
  };
  const result = await runTool('get_proposal_status', { proposalId: 'pr_applied' }, {
    sessionId: 'applied-consistent',
    getProposalResult: async () => payload,
  });
  const body = bodyOf(result);
  assert.equal(result.isError, undefined);
  assert.equal(body.ok, true);
  assert.equal(body.status, 'applied');
  assert.equal(body.mutationApplied, true);
  assert.equal(body.commandId, 'cmd_hardening');
});

test('applying TTL belirsizliğini expired/rolled_back yapmaz ve DO alarmını kullanır', async () => {
  const { ctx, values, alarms } = relayContext();
  const relay = new PhoneRelay(ctx, {});
  const now = Date.now();
  const row = {
    proposalId: 'pr_applying_ttl', commandId: 'cmd_applying_ttl', sessionId: 'session-applying',
    wsTag: 'ws-applying', status: 'applying', expiresAt: now + 60_000, updatedAt: now,
    result: proposal('pr_applying_ttl', 'applying', false),
  };
  await relay.writeProposalRecord(row);
  assert.ok(alarms.some((at) => Math.abs(at - row.expiresAt) < 2_000), 'TTL alarmı kurulmalı');

  row.expiresAt = Date.now() - 1;
  await ctx.storage.put('proposalResults', [row]);
  await relay.alarm();
  const stored = (await ctx.storage.get('proposalResults')).find((item) => item.proposalId === row.proposalId);
  assert.equal(stored.status, 'applying');
  assert.equal(stored.statusUnconfirmed, true);
  assert.equal(stored.result.statusUnconfirmed, true);
  assert.equal(stored.result.ttlExpired, true);
  assert.equal(stored.result.mutationApplied, false);
  assert.notEqual(stored.status, 'expired');
  assert.notEqual(stored.status, 'rolled_back');
  assert.ok(values.has('proposalResults'));
});

test('terminal proposal kaydı aynı status ile late result overwrite edemez', async () => {
  const { ctx } = relayContext();
  const relay = new PhoneRelay(ctx, {});
  const first = {
    proposalId: 'pr_terminal_immutable', commandId: 'cmd_terminal_immutable', sessionId: 'session-terminal',
    wsTag: 'ws-terminal', status: 'applied', expiresAt: Date.now() + 60_000, updatedAt: Date.now(),
    result: { ...proposal('pr_terminal_immutable', 'applied', true), result: { drawn: 1 } },
  };
  await relay.writeProposalRecord(first);
  const late = {
    ...first,
    result: { ...proposal('pr_terminal_immutable', 'applied', true), result: { drawn: 99 } },
    updatedAt: Date.now() + 1,
  };
  const stored = await relay.writeProposalRecord(late);
  assert.equal(stored.result.result.drawn, 1);
  assert.equal((await ctx.storage.get('proposalResults'))[0].result.result.drawn, 1);
});

test('socket kapanması applying kaydını unconfirmed bırakır', async () => {
  const { ctx } = relayContext();
  const relay = new PhoneRelay(ctx, {});
  const row = {
    proposalId: 'pr_socket_applying', commandId: 'cmd_socket_applying', sessionId: 'session-socket',
    wsTag: 'ws-socket', status: 'applying', expiresAt: Date.now() + 60_000, updatedAt: Date.now(),
    result: proposal('pr_socket_applying', 'applying', false),
  };
  await ctx.storage.put('proposalResults', [row]);
  await relay.closeProposalRecordsForSocket('ws-socket');
  const stored = (await ctx.storage.get('proposalResults'))[0];
  assert.equal(stored.status, 'applying');
  assert.equal(stored.result.connectionClosed, true);
  assert.equal(stored.result.statusUnconfirmed, true);
  assert.equal(stored.result.mutationApplied, false);
});
