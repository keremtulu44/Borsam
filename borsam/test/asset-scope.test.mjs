import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalAssetId, canonicalScopeKey, scopeDetails, storageScopeKey,
} from '../src/asset-scope.js';
import {
  normalizeAssistantAction, normalizeMcpOperation, prepareAssistantProposal,
} from '../src/assistant-actions.js';

const now = 1_800_000_000_000;

test('canonical asset ids recognize BIST, FX, commodities and legacy storage keys', () => {
  assert.equal(canonicalAssetId('THYAO'), 'BIST:THYAO');
  assert.equal(canonicalAssetId('bist:thyao'), 'BIST:THYAO');
  assert.equal(canonicalAssetId('USDTRY'), 'FX:USDTRY');
  assert.equal(canonicalAssetId('USDTRY=X'), 'FX:USDTRY');
  assert.equal(canonicalAssetId('THYAO.IS'), 'BIST:THYAO');
  assert.equal(canonicalAssetId('FX_USDTRY'), 'FX:USDTRY');
  assert.equal(canonicalAssetId('GRAMALTIN'), 'EMTIA:GRAMALTIN');
  // Explicit unknown markets must not be silently resolved to another market.
  assert.equal(canonicalAssetId('BIST:USDTRY'), 'BIST:USDTRY');
});

test('legacy and canonical scope keys have one logical identity but keep storage keys', () => {
  for (const scope of ['THYAO#D', 'BIST:THYAO#D', 'BIST:THYAO#1D']) {
    assert.equal(canonicalScopeKey(scope), 'BIST:THYAO#D');
    assert.equal(storageScopeKey(scope), 'THYAO#D');
  }
  for (const scope of ['USDTRY#240', 'FX:USDTRY#240', 'FX_USDTRY#240']) {
    assert.equal(canonicalScopeKey(scope), 'FX:USDTRY#240');
    assert.equal(storageScopeKey(scope), 'FX_USDTRY#240');
  }
  assert.deepEqual(scopeDetails('FX_USDTRY#D'), {
    scopeKey: 'FX:USDTRY#D', symbol: 'FX:USDTRY', timeframe: 'D',
  });
});

test('AI normalization canonicalizes short codes and scope-only actions', () => {
  const bist = normalizeAssistantAction({ type: 'draw', tool: 'trend', symbol: 'THYAO' }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D',
  });
  assert.equal(bist.symbol, 'BIST:THYAO');
  assert.equal(bist.scopeKey, 'BIST:THYAO#D');
  const fx = normalizeAssistantAction({ type: 'draw', tool: 'trend', symbol: 'USDTRY' }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D',
  });
  assert.equal(fx.symbol, 'FX:USDTRY');
  assert.equal(fx.scopeKey, 'FX:USDTRY#D');
  const fromScope = normalizeAssistantAction({ type: 'draw', tool: 'trend', scopeKey: 'FX_USDTRY#D' }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D',
  });
  assert.equal(fromScope.symbol, 'FX:USDTRY');
  assert.equal(fromScope.scopeKey, 'FX:USDTRY#D');
  const asset = normalizeAssistantAction({ type: 'asset', symbol: 'USDTRY' }, { symbol: 'BIST:THYAO', timeframe: 'D' });
  assert.equal(asset.id, 'FX:USDTRY');
  const symbol = normalizeAssistantAction({ type: 'symbol', id: 'GARAN' }, { symbol: 'BIST:THYAO', timeframe: 'D' });
  assert.equal(symbol.ticker, 'GARAN');
  const timeframe = normalizeAssistantAction({ type: 'timeframe', timeframe: '240' }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D',
  });
  assert.equal(timeframe.tf, '240');
  assert.equal(timeframe.scopeKey, 'BIST:THYAO#240');
  const symbolOnly = normalizeAssistantAction({ type: 'asset', id: 'USDTRY' }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D',
  });
  assert.equal(symbolOnly.scopeKey, 'FX:USDTRY#D');
});

test('AI target conflicts fail closed instead of changing approval scope', () => {
  assert.throws(() => normalizeAssistantAction({
    type: 'draw', symbol: 'THYAO', scopeKey: 'BIST:GARAN#D',
  }, { symbol: 'BIST:THYAO', timeframe: 'D' }), /scope kapsamı/i);
  assert.throws(() => normalizeAssistantAction({
    type: 'draw', symbol: 'THYAO', timeframe: '240', scopeKey: 'BIST:THYAO#D',
  }, { symbol: 'BIST:THYAO', timeframe: 'D' }), /zaman dilimi ve scope/i);
  assert.throws(() => normalizeAssistantAction({ type: 'draw', tool: 'trend' }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'FX:USDTRY#D',
  }), /Aktif symbol ve scope/i);
  assert.throws(() => normalizeAssistantAction({
    type: 'asset', id: 'FX:USDTRY', symbol: 'BIST:THYAO',
  }, { symbol: 'BIST:THYAO', timeframe: 'D' }), /varlık alanları/i);
  assert.throws(() => normalizeAssistantAction({
    type: 'timeframe', timeframe: 'D', tf: '240',
  }, { symbol: 'BIST:THYAO', timeframe: 'D' }), /zaman dilimi alanları/i);
});

test('MCP normalization uses the same BIST and FX canonical mapping', () => {
  const bist = normalizeMcpOperation('draw_layer', { layer: 'trend', symbol: 'THYAO' }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D',
  });
  assert.equal(bist.scopeKey, 'BIST:THYAO#D');
  const fx = normalizeMcpOperation('draw_layer', { layer: 'trend', symbol: 'USDTRY' }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D',
  });
  assert.equal(fx.scopeKey, 'FX:USDTRY#D');
  assert.equal(fx.params.symbol, 'FX:USDTRY');
  const shortTf = normalizeMcpOperation('set_viewport', { symbol: 'USDTRY', tf: '240', lastN: 20 }, {
    symbol: 'BIST:THYAO', timeframe: 'D', scopeKey: 'BIST:THYAO#D',
  });
  assert.equal(shortTf.timeframe, '240');
  assert.equal(shortTf.params.timeframe, '240');
  assert.equal(shortTf.params.tf, '240');
  assert.equal(shortTf.params.symbol, 'FX:USDTRY');
  const alias = normalizeMcpOperation('open_asset', { id: 'USDTRY=X', tf: '1D' }, {
    symbol: 'BIST:THYAO', timeframe: 'D',
  });
  assert.equal(alias.params.id, 'FX:USDTRY');
  assert.equal(alias.params.symbol, 'FX:USDTRY');
  assert.equal(alias.params.timeframe, 'D');
});

test('timeframe-only action is navigation: no approval proposal is created', () => {
  const prepared = prepareAssistantProposal([{ type: 'timeframe', timeframe: '240' }], {
    source: 'chat', now,
    context: { symbol: 'THYAO', timeframe: 'D', scopeKey: 'THYAO#D' },
  });
  assert.equal(prepared.requiresApproval, false, 'zaman dilimi geçişi onay istemez');
  assert.equal(prepared.proposal, null, 'gezinme için proposal üretilmemeli');
});

test('drawing proposal with timeframe keeps request scope and approved target scope distinct', () => {
  const prepared = prepareAssistantProposal([{ type: 'draw', tool: 'trend', timeframe: '240' }], {
    source: 'chat', now,
    context: { symbol: 'THYAO', timeframe: 'D', scopeKey: 'THYAO#D' },
  });
  assert.equal(prepared.requiresApproval, true, 'çizim onay ister');
  assert.equal(prepared.proposal.requestScopeKey, 'BIST:THYAO#D');
  assert.equal(prepared.proposal.scopeKey, 'BIST:THYAO#240');
  assert.equal(prepared.proposal.operations[0].scopeKey, 'BIST:THYAO#240');
  assert.equal(prepared.proposal.operations[0].timeframe, '240');
  assert.equal(prepared.proposal.operations[0].symbol, 'BIST:THYAO');
});

test('proposal request and target scopes canonicalize without weakening hashes', () => {
  const prepared = prepareAssistantProposal([
    { type: 'draw', tool: 'trend', symbol: 'THYAO', timeframe: '1D' },
  ], {
    source: 'chat', now,
    context: { symbol: 'THYAO', timeframe: 'D', scopeKey: 'THYAO#1D' },
  });
  assert.equal(prepared.proposal.scopeKey, 'BIST:THYAO#D');
  assert.equal(prepared.proposal.requestScopeKey, 'BIST:THYAO#D');
  assert.equal(prepared.proposal.operations[0].scopeKey, 'BIST:THYAO#D');
});
