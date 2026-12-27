import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  approveProposal, beginProposal, createProposal, requestApproval, transitionProposal,
} from '../../shared/approval-contract.js';
import { AssistantActionService } from '../src/assistant-actions.js';
import { actionCardModel } from '../src/action-card.js';

const now = 1_800_000_000_000;
const draw = { type: 'draw', tool: 'trend' };

test('executor ok:false cannot be completed as applied', async () => {
  const service = new AssistantActionService({
    now: () => now,
    executor: async () => ({ ok: false, error: 'render failed' }),
  });
  const pending = await service.request([draw], {
    source: 'offline', context: { symbol: 'BIST:THYAO', timeframe: 'D' },
  });
  await assert.rejects(() => service.approve(pending.proposalId), /render failed/);
  assert.equal(service.get(pending.proposalId).status, 'rolled_back');
  assert.equal(service.get(pending.proposalId).mutationApplied, false);
});

test('expireDue emits an explicit expired result without executing the operation', async () => {
  let clock = now;
  let executions = 0;
  const results = [];
  const service = new AssistantActionService({
    now: () => clock,
    executor: async () => { executions += 1; return { ok: true }; },
    onResult: (proposal, payload) => results.push({ proposal, payload }),
  });
  const pending = await service.request([draw], {
    source: 'offline', context: { symbol: 'BIST:THYAO', timeframe: 'D' }, ttlMs: 10,
  });
  clock += 11;
  const expired = service.expireDue();
  assert.equal(expired.length, 1);
  assert.equal(executions, 0);
  assert.equal(results.at(-1).payload.status, 'expired');
  assert.equal(results.at(-1).payload.mutationApplied, false);
  assert.equal(service.get(pending.proposalId).status, 'expired');
});

test('applying cannot be cancelled with a false mutationApplied claim', () => {
  const draft = createProposal({
    id: 'pr_apply', source: 'mcp', operations: [draw], symbol: 'BIST:THYAO', now,
  });
  const waiting = requestApproval(draft, { now });
  const approved = approveProposal(waiting, { now: now + 1, approvalHash: waiting.approvalHash });
  const applying = beginProposal(approved, { now: now + 2 });
  assert.throws(() => transitionProposal(applying, 'cancelled', { now: now + 3 }), /geçersiz durum/i);
});

test('action card labels a partial applied result instead of full completion', () => {
  const proposal = {
    id: 'pr_partial', commandId: 'r_partial', scopeKey: 'BIST:THYAO#D', expiresAt: now + 1000,
    operations: [draw], classification: { mutatingCount: 1 }, status: 'applied', mutationApplied: true,
  };
  const model = actionCardModel(proposal, { status: 'applied', partial: true, mutationApplied: true });
  assert.equal(model.partial, true);
  assert.equal(model.statusLabel, 'KISMI UYGULAMA');
});
