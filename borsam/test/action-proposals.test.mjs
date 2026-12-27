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
