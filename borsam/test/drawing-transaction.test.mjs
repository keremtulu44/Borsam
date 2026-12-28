import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DrawingTransactionManager } from '../src/drawing-transaction.js';
import { createProposal, requestApproval, approveProposal } from '../../shared/approval-contract.js';

function harness({ fail = false } = {}) {
  let drawings = [{ id: 'user-old', type: 'box' }];
  let owned = { manual: ['user-old'] };
  let persists = 0;
  let restores = 0;
  let scope = 'BIST:THYAO#D';
  const manager = new DrawingTransactionManager({
    capture: async () => ({ drawings: structuredClone(drawings), owned: structuredClone(owned), scopeKey: scope }),
    restore: async (_scope, snapshot) => { restores += 1; drawings = structuredClone(snapshot.drawings); owned = structuredClone(snapshot.owned); },
    persist: async () => { persists += 1; },
    assertScope: (key) => key === scope,
    onPersistenceChange: () => {},
    idFactory: () => 'tx_test',
  });
  return {
    manager,
    get drawings() { return drawings; }, get owned() { return owned; },
    get persists() { return persists; }, get restores() { return restores; },
    setScope(value) { scope = value; },
    async apply(context) {
      drawings = [...drawings, { id: `new-${context.transactionId}`, type: 'trendline' }];
      owned = { ...owned, ai: [...(owned.ai ?? []), `new-${context.transactionId}`] };
      if (fail) throw new Error('render failed');
      return { ok: true, drawn: 1, rendered: 1 };
    },
  };
}

test('manual transaction commits once and rollback restores previous drawing JSON/owned state', async () => {
  const h = harness();
  const result = await h.manager.execute({ scopeKey: 'BIST:THYAO#D', source: 'manual', operations: [{ type: 'draw' }], apply: h.apply });
  assert.equal(result.status, 'applied');
  assert.equal(h.drawings.length, 2);
  assert.equal(h.persists, 1);

  const failing = harness({ fail: true });
  await assert.rejects(() => failing.manager.execute({ scopeKey: 'BIST:THYAO#D', source: 'manual', operations: [{ type: 'draw' }], apply: failing.apply }), /render failed/);
  assert.deepEqual(failing.drawings, [{ id: 'user-old', type: 'box' }]);
  assert.deepEqual(failing.owned, { manual: ['user-old'] });
  assert.equal(failing.restores, 1);
});

test('scope change invalidates an approved transaction before persistence', async () => {
  const h = harness();
  const now = 1_800_000_000_000;
  const draft = createProposal({ id: 'pr_tx', source: 'chat', operations: [{ type: 'draw' }], symbol: 'BIST:THYAO', timeframe: 'D', now });
  const waiting = requestApproval(draft, { now });
  const approved = approveProposal(waiting, { now: now + 1, approvalHash: waiting.approvalHash });
  h.setScope('BIST:GARAN#D');
  await assert.rejects(() => h.manager.execute({
    scopeKey: 'BIST:THYAO#D', source: 'chat', proposal: approved, operations: [{ type: 'draw' }], apply: h.apply,
  }), /kapsam/i);
  assert.equal(h.drawings.length, 1);
  assert.equal(h.persists, 0);
});

test('AI transaction requires approval and detects scope/hash mismatch', async () => {
  const h = harness();
  await assert.rejects(() => h.manager.execute({ scopeKey: 'BIST:THYAO#D', source: 'mcp', operations: [{ type: 'draw' }], apply: h.apply }), /onay/i);
  assert.equal(h.drawings.length, 1);
});

test('approved target scope may differ from the original request scope without weakening hash checks', async () => {
  const h = harness();
  const now = 1_800_000_000_000;
  const operations = [{ type: 'draw', symbol: 'BIST:GARAN', timeframe: 'D' }];
  const draft = createProposal({
    id: 'pr_cross_scope', source: 'mcp', operations,
    symbol: 'BIST:GARAN', timeframe: 'D', scopeKey: 'BIST:GARAN#D',
    requestScopeKey: 'BIST:THYAO#D', now,
  });
  const waiting = requestApproval(draft, { now });
  const approved = approveProposal(waiting, { now: now + 1, approvalHash: waiting.approvalHash });
  h.setScope('BIST:GARAN#D');
  const result = await h.manager.execute({
    scopeKey: 'BIST:GARAN#D', requestScopeKey: 'BIST:THYAO#D',
    allowedScopeKeys: ['BIST:THYAO#D', 'BIST:GARAN#D'],
    source: 'mcp', proposal: approved, operations, apply: h.apply,
  });
  assert.equal(result.status, 'applied');
  await assert.rejects(() => h.manager.execute({
    scopeKey: 'BIST:GARAN#D', requestScopeKey: 'BIST:THYAO#D',
    source: 'mcp', proposal: { ...approved, operations: [{ type: 'clear' }] }, operations,
    apply: h.apply,
  }), /değişti|eşleşmiyor/i);
});

test('per-scope conflict rejects parallel transaction', async () => {
  const h = harness();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = h.manager.execute({ scopeKey: 'BIST:THYAO#D', source: 'manual', operations: [], apply: async () => { await gate; return { ok: true }; } });
  await assert.rejects(() => h.manager.execute({ scopeKey: 'BIST:THYAO#D', source: 'manual', operations: [], apply: h.apply }), /sürüyor/i);
  release();
  await first;
});

test('TTL expiry during apply rolls back instead of committing an expired approval', async () => {
  let now = 1_000;
  let drawings = [{ id: 'old', type: 'box' }];
  const operations = [{ type: 'draw' }];
  const draft = createProposal({
    id: 'pr_ttl_apply', source: 'chat', operations, scopeKey: 'BIST:THYAO#D',
    requestScopeKey: 'BIST:THYAO#D', now: 1_000, ttlMs: 50,
  });
  const waiting = requestApproval(draft, { now: 1_000 });
  const approved = approveProposal(waiting, { now: 1_001, approvalHash: waiting.approvalHash });
  let persists = 0;
  let commitPersists = 0;
  const manager = new DrawingTransactionManager({
    now: () => now,
    capture: async () => ({ scopeKey: 'BIST:THYAO#D', drawings: structuredClone(drawings), owned: {} }),
    restore: async (_scope, snapshot) => { drawings = structuredClone(snapshot.drawings); },
    persist: async (_scope, payload) => { persists += 1; if (!payload.rolledBack) commitPersists += 1; },
    getScope: () => 'BIST:THYAO#D',
    idFactory: () => 'tx_ttl_apply',
  });
  await assert.rejects(() => manager.execute({
    scopeKey: 'BIST:THYAO#D', source: 'chat', proposal: approved, operations,
    apply: async () => {
      drawings = [...drawings, { id: 'new', type: 'box' }];
      now = 1_100;
      return { ok: true, drawn: 1, rendered: 1 };
    },
  }), /süresi doldu/i);
  assert.deepEqual(drawings, [{ id: 'old', type: 'box' }]);
  assert.equal(commitPersists, 0);
  assert.equal(persists, 1, 'yalnız rollback persistence çalışmalı');
});

test('failed restore leaves the proposal applying instead of falsely reporting rolled_back', async () => {
  const operations = [{ type: 'draw' }];
  const draft = createProposal({
    id: 'pr_restore_error', source: 'chat', operations, scopeKey: 'BIST:THYAO#D', now: 1_000,
  });
  const waiting = requestApproval(draft, { now: 1_000 });
  const approved = approveProposal(waiting, { now: 1_001, approvalHash: waiting.approvalHash });
  const manager = new DrawingTransactionManager({
    now: () => 1_002,
    capture: async () => ({ scopeKey: 'BIST:THYAO#D', drawings: [], owned: {} }),
    restore: async () => { throw new Error('Vela history unavailable'); },
    persist: async () => {},
    getScope: () => 'BIST:THYAO#D',
    idFactory: () => 'tx_restore_error',
  });
  await assert.rejects(() => manager.execute({
    scopeKey: 'BIST:THYAO#D', source: 'chat', proposal: approved, operations,
    apply: async () => { throw new Error('render failed'); },
  }), (error) => {
    assert.equal(error.proposal.status, 'applying');
    assert.match(error.rollbackError.message, /history unavailable/i);
    return true;
  });
});

test('omitted snapshotType uses the drawing contract for both capture calls', async () => {
  const snapshotTypes = [];
  const manager = new DrawingTransactionManager({
    capture: async (_scope, { snapshotType } = {}) => {
      snapshotTypes.push(snapshotType);
      return { scopeKey: 'BIST:THYAO#D', drawings: [], owned: {} };
    },
    restore: async () => {},
    persist: async () => {},
    getScope: () => 'BIST:THYAO#D',
  });
  const result = await manager.execute({
    scopeKey: 'BIST:THYAO#D', source: 'manual', operations: [{ type: 'draw' }],
    apply: async () => ({ ok: true, createdIds: ['new-drawing'] }),
  });
  assert.equal(result.status, 'applied');
  assert.deepEqual(snapshotTypes, ['drawing', 'drawing']);
});

test('app snapshot commit receives handler-reported created indicator IDs', async () => {
  let committedIds = null;
  const manager = new DrawingTransactionManager({
    capture: async (_scope, { snapshotType } = {}) => ({
      scopeKey: 'BIST:THYAO#D', kind: snapshotType === 'app' ? 'app' : 'drawing',
      drawings: [], state: snapshotType === 'app' ? {} : undefined,
    }),
    restore: async () => {},
    persist: async (_scope, { context, rolledBack }) => {
      if (!rolledBack) committedIds = [...context.createdIds];
    },
    getScope: () => 'BIST:THYAO#D',
  });
  const result = await manager.execute({
    scopeKey: 'BIST:THYAO#D', source: 'manual', snapshotType: 'app', operations: [{ type: 'indicator' }],
    apply: async () => ({ ok: true, createdIds: ['indicator-new'] }),
  });
  assert.equal(result.status, 'applied');
  assert.deepEqual(committedIds, ['indicator-new']);
  assert.deepEqual(result.createdIds, ['indicator-new']);
});

test('a supplied requestHash cannot authorize different operations', async () => {
  const h = harness();
  const now = 1_800_000_000_000;
  const operations = [{ type: 'draw' }];
  const draft = createProposal({
    id: 'pr_hash_bypass', source: 'chat', operations,
    symbol: 'BIST:THYAO', timeframe: 'D', now,
  });
  const waiting = requestApproval(draft, { now });
  const approved = approveProposal(waiting, { now: now + 1, approvalHash: waiting.approvalHash });
  let applied = false;
  await assert.rejects(() => h.manager.execute({
    scopeKey: 'BIST:THYAO#D', source: 'chat', proposal: approved,
    operations: [{ type: 'clear' }], requestHash: approved.requestHash,
    apply: async () => { applied = true; return { ok: true }; },
  }), /hash|içerik/i);
  assert.equal(applied, false);
  assert.equal(h.drawings.length, 1);
  assert.equal(h.persists, 0);
});

test('TTL expiry during commit persistence rolls back instead of applying', async () => {
  let now = 1_000;
  let drawings = [{ id: 'old', type: 'box' }];
  let commitPersists = 0;
  let rollbackPersists = 0;
  let restores = 0;
  const operations = [{ type: 'draw' }];
  const draft = createProposal({
    id: 'pr_ttl_persist', source: 'chat', operations, scopeKey: 'BIST:THYAO#D',
    requestScopeKey: 'BIST:THYAO#D', now: 1_000, ttlMs: 50,
  });
  const waiting = requestApproval(draft, { now: 1_000 });
  const approved = approveProposal(waiting, { now: 1_001, approvalHash: waiting.approvalHash });
  const manager = new DrawingTransactionManager({
    now: () => now,
    capture: async () => ({ scopeKey: 'BIST:THYAO#D', drawings: structuredClone(drawings), owned: {} }),
    restore: async (_scope, snapshot) => { restores += 1; drawings = structuredClone(snapshot.drawings); },
    persist: async (_scope, payload) => {
      if (payload.rolledBack) rollbackPersists += 1;
      else { commitPersists += 1; now = 2_000; }
    },
    getScope: () => 'BIST:THYAO#D',
    idFactory: () => 'tx_ttl_persist',
  });
  await assert.rejects(() => manager.execute({
    scopeKey: 'BIST:THYAO#D', source: 'chat', proposal: approved, operations,
    apply: async () => {
      drawings = [...drawings, { id: 'new', type: 'box' }];
      return { ok: true, drawn: 1, rendered: 1 };
    },
  }), /süresi doldu/i);
  assert.deepEqual(drawings, [{ id: 'old', type: 'box' }]);
  assert.equal(commitPersists, 1);
  assert.equal(rollbackPersists, 1);
  assert.equal(restores, 1);
});

test('approved scope transition commits on target and rollback returns to request scope', async () => {
  const request = 'BIST:THYAO#D';
  const target = 'BIST:THYAO#240';
  const documents = new Map([
    [request, [{ id: 'old-d', type: 'box' }]],
    [target, [{ id: 'old-240', type: 'box' }]],
  ]);
  let scope = request;
  const persistCalls = [];
  const activateScope = async (next) => { scope = next; };
  const manager = new DrawingTransactionManager({
    capture: async (scopeKey) => ({ scopeKey, drawings: structuredClone(documents.get(scopeKey)), owned: {} }),
    restore: async (scopeKey, snapshot) => { documents.set(scopeKey, structuredClone(snapshot.drawings)); },
    persist: async (scopeKey, payload) => { persistCalls.push({ scopeKey, rolledBack: Boolean(payload.rolledBack) }); },
    getScope: () => scope,
  });
  const operations = [{ type: 'draw' }];
  const options = {
    scopeKey: target, requestScopeKey: request, returnScopeKey: request,
    activateScope, source: 'manual', operations,
  };
  const applied = await manager.execute({
    ...options,
    apply: async () => {
      documents.get(target).push({ id: 'new-240', type: 'box' });
      return { ok: true, drawn: 1, rendered: 1 };
    },
  });
  assert.equal(applied.status, 'applied');
  assert.equal(scope, target, 'commit hedef kapsama kalmalı');
  assert.equal(documents.get(target).length, 2);
  assert.deepEqual(persistCalls.at(-1), { scopeKey: target, rolledBack: false });

  documents.set(target, [{ id: 'old-240', type: 'box' }]);
  scope = request;
  persistCalls.length = 0;
  await assert.rejects(() => manager.execute({
    ...options,
    apply: async () => {
      documents.get(target).push({ id: 'partial', type: 'box' });
      throw new Error('render failed');
    },
  }), /render failed/);
  assert.equal(scope, request, 'rollback istek kapsamına dönmeli');
  assert.deepEqual(documents.get(target), [{ id: 'old-240', type: 'box' }]);
  assert.deepEqual(documents.get(request), [{ id: 'old-d', type: 'box' }]);
  assert.deepEqual(persistCalls.at(-1), { scopeKey: target, rolledBack: true });
});

test('failed return to request scope keeps approved proposal applying', async () => {
  const request = 'BIST:THYAO#D';
  const target = 'BIST:THYAO#240';
  const operations = [{ type: 'draw' }];
  const draft = createProposal({
    id: 'pr_return_error', source: 'mcp', operations,
    symbol: 'BIST:THYAO', timeframe: '240', scopeKey: target, requestScopeKey: request, now: 1_000,
  });
  const waiting = requestApproval(draft, { now: 1_000 });
  const approved = approveProposal(waiting, { now: 1_001, approvalHash: waiting.approvalHash });
  let scope = request;
  const manager = new DrawingTransactionManager({
    now: () => 1_002,
    capture: async (scopeKey) => ({ scopeKey, drawings: [], owned: {} }),
    restore: async () => {},
    persist: async () => {},
    getScope: () => scope,
  });
  await assert.rejects(() => manager.execute({
    scopeKey: target, requestScopeKey: request, returnScopeKey: request,
    activateScope: async (next) => {
      if (next === request) throw new Error('return scope unavailable');
      scope = next;
    },
    source: 'mcp', proposal: approved, operations,
    apply: async () => { throw new Error('render failed'); },
  }), (error) => {
    assert.equal(error.proposal.status, 'applying');
    assert.match(error.restoreError.message, /return scope unavailable/);
    return true;
  });
  assert.equal(scope, target, 'başarısız kapsam dönüşünde hedefte kalmak güvenli');
});
