import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyOperation, classifyOperations, createProposal, operationHash,
  requestApproval, approveProposal, beginProposal, completeProposal,
  assertProposalApproval, transitionProposal, approvalRequiredPayload,
} from '../../shared/approval-contract.js';
import { ProposalStore } from '../src/action-proposals.js';
import { AssistantActionService, prepareAssistantProposal } from '../src/assistant-actions.js';

const now = 1_800_000_000_000;
const draw = { type: 'draw', tool: 'trend' };

test('operation classification is fail-closed and read-only sub-actions stay read-only', () => {
  assert.equal(classifyOperation({ type: 'quote' }).mutating, false);
  assert.equal(classifyOperation({ type: 'unknown_future_action' }).mutating, true);
  assert.equal(classifyOperation({ method: 'manage_alerts', params: { action: 'list' } }).mutating, false);
  assert.equal(classifyOperation({ method: 'manage_alerts', params: { action: 'add' } }).mutating, true);
  assert.equal(classifyOperation({ method: 'manage_replay', params: { action: 'state' } }).mutating, false);
  assert.equal(classifyOperation({ method: 'capture_chart_image', params: { applyViewport: {} } }).mutating, true);
  assert.equal(classifyOperations([{ type: 'quote' }, draw]).requiresApproval, true);
});

test('proposal transitions enforce hash, scope, TTL and terminal states', () => {
  const draft = createProposal({ id: 'pr_test', source: 'chat', operations: [draw], symbol: 'BIST:THYAO', timeframe: 'D', now, ttlMs: 1000 });
  assert.equal(draft.status, 'draft');
  assert.equal(draft.mutationApplied, false);
  const waiting = requestApproval(draft, { now });
  const approved = approveProposal(waiting, { now: now + 1, approvalHash: waiting.approvalHash });
  assert.equal(approved.status, 'approved');
  assert.equal(assertProposalApproval(approved, { scopeKey: approved.scopeKey, requestHash: approved.requestHash, now: now + 2 }), true);
  assert.throws(() => assertProposalApproval(approved, { scopeKey: 'BIST:GARAN#D', requestHash: approved.requestHash, now: now + 2 }), /kapsam/i);
  assert.throws(() => assertProposalApproval({ ...approved, operations: [{ type: 'clear' }] }, { scopeKey: approved.scopeKey, now: now + 2 }), /değişti/i);
  assert.throws(() => assertProposalApproval(approved, { scopeKey: approved.scopeKey, requestHash: approved.requestHash, now: now + 1000 }), /süresi/i);
  const applying = beginProposal(approved, { now: now + 3 });
  const applied = completeProposal(applying, { ids: ['d1'] }, { now: now + 4 });
  assert.equal(applied.status, 'applied');
  assert.equal(applied.mutationApplied, true);
  assert.throws(() => transitionProposal(applied, 'rolled_back', { now: now + 5 }), /geçersiz durum/i);
  assert.equal(approvalRequiredPayload(waiting).mutationApplied, false);
});

test('proposal store is idempotent about command lookup and rejects invalid transitions', () => {
  const store = new ProposalStore({ now: () => now, random: () => 0.5 });
  const created = store.create({ id: 'pr_store', commandId: 'r1', source: 'mcp', operations: [draw], symbol: 'BIST:THYAO', timeframe: 'D' });
  assert.equal(store.getByCommand('r1').id, created.id);
  store.requestApproval(created.id);
  assert.throws(() => store.begin(created.id), /geçersiz durum/i);
  store.approve(created.id, { approvalHash: store.get(created.id).approvalHash });
  assert.equal(store.get(created.id).status, 'approved');
  store.reject(created.id);
  assert.equal(store.get(created.id).status, 'rejected');
  assert.throws(() => store.approve(created.id), /geçersiz durum/i);
});

test('assistant request does not execute mutating operations before approval', async () => {
  let executions = 0;
  const service = new AssistantActionService({
    now: () => now,
    executor: async () => { executions += 1; return { ok: true }; },
  });
  const pending = await service.request([draw], { source: 'offline', context: { symbol: 'BIST:THYAO', timeframe: 'D' } });
  assert.equal(pending.status, 'approval_required');
  assert.equal(pending.mutationApplied, false);
  assert.equal(executions, 0);
  const result = await service.approve(pending.proposalId, { scopeKey: pending.proposal.scopeKey });
  assert.equal(result.status, 'applied');
  assert.equal(executions, 1);
  await assert.rejects(() => service.approve(pending.proposalId), /zaten|geçersiz|onay/i);
});

test('AI and offline mutating actions require a proposal and explicit approval', async () => {
  for (const source of ['chat', 'offline']) {
    let executions = 0;
    let proposalCards = 0;
    const service = new AssistantActionService({
      now: () => now,
      executor: async (_operations, { proposal }) => {
        executions += 1;
        assert.equal(proposal.status, 'applying');
        return { ok: true, rendered: 1 };
      },
      onProposal: () => { proposalCards += 1; },
    });
    const pending = await service.request([draw], {
      source,
      context: { symbol: 'BIST:THYAO', timeframe: 'D' },
    });
    assert.equal(pending.status, 'approval_required');
    assert.equal(pending.mutationApplied, false);
    assert.equal(executions, 0);
    assert.equal(proposalCards, 1);
    const result = await service.approve(pending.proposalId);
    assert.equal(result.status, 'applied');
    assert.equal(result.mutationApplied, true);
    assert.equal(result.result.rendered, 1);
    assert.equal(executions, 1);
    assert.equal(service.list().at(-1).status, 'applied');
  }
});

test('partial and nested error results keep their real mutation state after approval', async () => {
  const partialService = new AssistantActionService({
    now: () => now,
    executor: async () => ({ ok: true, rendered: 1, verified: false, partial: true }),
  });
  const pending = await partialService.request([draw], {
    source: 'chat', context: { symbol: 'BIST:THYAO', timeframe: 'D' },
  });
  const partial = await partialService.approve(pending.proposalId);
  assert.equal(partial.status, 'applied');
  assert.equal(partial.mutationApplied, true);
  assert.equal(partial.partial, true);
  assert.equal(partial.verified, false);

  const errorService = new AssistantActionService({
    now: () => now,
    executor: async () => ({ ok: true, results: [{ ok: false, error: 'nested render failed' }] }),
  });
  const errorPending = await errorService.request([draw], {
    source: 'offline', context: { symbol: 'BIST:THYAO', timeframe: 'D' },
  });
  await assert.rejects(() => errorService.approve(errorPending.proposalId), /nested render failed/);
  assert.equal(errorService.list().at(-1).status, 'rolled_back');
  assert.equal(errorService.list().at(-1).mutationApplied, false);
});

test('all mutating sources remain fail-closed even when automatic approval is requested', async () => {
  for (const source of ['chat', 'offline', 'mcp']) {
    let executions = 0;
    const service = new AssistantActionService({
      now: () => now,
      executor: async () => { executions += 1; return { ok: true }; },
    });
    const pending = await service.request([draw], {
      source, autoApprove: true,
      context: { symbol: 'BIST:THYAO', timeframe: 'D' },
    });
    assert.equal(pending.status, 'approval_required');
    assert.equal(pending.mutationApplied, false);
    assert.equal(executions, 0);
  }
});

test('assistant scope mismatch cannot be approved and read-only actions execute directly', async () => {
  let executions = 0;
  const service = new AssistantActionService({ now: () => now, executor: async () => { executions += 1; return 'ok'; } });
  const pending = await service.request([draw], { context: { symbol: 'BIST:THYAO', timeframe: 'D' } });
  await assert.rejects(() => service.approve(pending.proposalId, { scopeKey: 'BIST:GARAN#D' }), /kapsam/i);
  assert.equal(executions, 0);
  const read = await service.request([{ type: 'quote', symbol: 'THYAO' }], { context: { symbol: 'BIST:THYAO' } });
  assert.equal(read.status, 'executed');
  assert.equal(executions, 1);
});

test('mixed mutating scopes are rejected instead of silently choosing the first target', () => {
  assert.throws(() => prepareAssistantProposal([
    { type: 'draw', tool: 'trend', symbol: 'THYAO', timeframe: 'D' },
    { type: 'draw', tool: 'destek', symbol: 'GARAN', timeframe: 'D' },
  ], { source: 'offline', context: { symbol: 'BIST:THYAO', timeframe: 'D' }, now }), /farklı sembol|ayrı iste/i);
});

test('MCP operation preparation preserves method params and command correlation', () => {
  const prepared = prepareAssistantProposal({ method: 'draw_layer', params: { layer: 'destek', symbol: 'THYAO', timeframe: '15' } }, {
    source: 'mcp', commandId: 'r_mcp', context: { symbol: 'BIST:THYAO', timeframe: 'D' }, now,
  });
  assert.equal(prepared.requiresApproval, true);
  assert.equal(prepared.proposal.commandId, 'r_mcp');
  assert.equal(prepared.proposal.operations[0].method, 'draw_layer');
  assert.equal(prepared.proposal.scopeKey, 'BIST:THYAO#15');
  assert.equal(prepared.proposal.requestHash, operationHash({ operations: prepared.proposal.operations, scopeKey: prepared.proposal.scopeKey }));
});

test('abort after apply starts rolls back the proposal instead of marking it applied', async () => {
  const controller = new AbortController();
  const service = new AssistantActionService({
    now: () => now,
    executor: async () => {
      controller.abort();
      return { ok: true, rendered: 1 };
    },
  });
  const pending = await service.request([draw], { context: { symbol: 'BIST:THYAO', timeframe: 'D' } });
  await assert.rejects(() => service.approve(pending.proposalId, {
    scopeKey: pending.proposal.scopeKey, signal: controller.signal,
  }), /iptal/i);
  assert.equal(service.get(pending.proposalId).status, 'rolled_back');
  assert.equal(service.get(pending.proposalId).mutationApplied, false);
});
