// AI/offline/MCP intent'lerini ortak operation sözleşmesine çevirir.
// Bu modül mutasyon yapmaz; yalnızca proposal ve executor arasındaki sınırı kurar.
import {
  APPROVAL_PROTOCOL_VERSION,
  classifyOperation,
  classifyOperations,
  createProposal,
  normalizeTimeframe,
  operationHash,
  requestApproval,
} from '../../shared/approval-contract.js';
import { ProposalStore } from './action-proposals.js';
import { canonicalAssetId, canonicalScopeKey, scopeDetails, splitScopeKey } from './asset-scope.js';

export const MAX_ASSISTANT_OPERATIONS = 12;
export const ASSISTANT_SOURCES = new Set(['chat', 'offline', 'mcp']);

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const clean = (value, max = 300) => String(value ?? '').trim().slice(0, max);

/**
 * AI/MCP hedefini aynı canonical symbol/TF/scope triple'a indirger.
 * Model scope'u ile açık symbol/TF çelişirse işlemin onay hash'i belirsiz
 * olamasın diye fail-closed hata verir.
 */
function normalizeTarget(action, context = {}, method = '') {
  const type = String(action.type ?? action.kind ?? action.action ?? method ?? '').toLowerCase();
  const explicitValues = [action.symbol, action.assetId, action.ticker, action.varlik,
    (['asset', 'symbol', 'open_asset'].includes(type) ? action.id : null)]
    .filter((value) => value != null && clean(value, 80))
    .map((value) => canonicalAssetId(clean(value, 80)));
  if (new Set(explicitValues).size > 1) {
    throw Object.assign(new Error('AI eylemindeki symbol/varlık alanları eşleşmiyor.'), { code: 'scope_mismatch' });
  }
  const explicit = explicitValues[0] ?? '';
  const explicitId = explicit;
  const actionParts = action.scopeKey ? splitScopeKey(action.scopeKey) : null;
  const contextParts = !action.scopeKey && !explicit && context.scopeKey
    ? splitScopeKey(context.scopeKey) : null;
  const inheritedParts = actionParts ?? contextParts;
  const inheritedId = inheritedParts?.symbol ? canonicalAssetId(inheritedParts.symbol) : '';
  if (actionParts && explicitId && inheritedId && explicitId !== inheritedId) {
    throw Object.assign(new Error('AI eylemindeki symbol ve scope kapsamı eşleşmiyor.'), { code: 'scope_mismatch' });
  }
  const contextSymbol = context.symbol || context.assetId || '';
  const contextId = contextSymbol ? canonicalAssetId(contextSymbol) : inheritedId || 'UNKNOWN';
  if (contextParts && contextSymbol && inheritedId && contextId !== inheritedId) {
    throw Object.assign(new Error('Aktif symbol ve scope kapsamı eşleşmiyor.'), { code: 'scope_mismatch' });
  }
  const symbol = explicitId || (actionParts ? inheritedId : '') || canonicalAssetId(contextId);
  const timeframeValues = [action.timeframe, action.tf]
    .filter((value) => value != null && clean(value, 40))
    .map((value) => normalizeTimeframe(value));
  if (new Set(timeframeValues).size > 1) {
    throw Object.assign(new Error('AI eylemindeki zaman dilimi alanları eşleşmiyor.'), { code: 'scope_mismatch' });
  }
  const explicitTimeframe = timeframeValues[0] ?? null;
  const inheritedTimeframe = actionParts?.timeframe ?? contextParts?.timeframe ?? null;
  if (contextParts && context.timeframe != null && inheritedTimeframe
    && normalizeTimeframe(context.timeframe) !== normalizeTimeframe(inheritedTimeframe)) {
    throw Object.assign(new Error('Aktif zaman dilimi ve scope kapsamı eşleşmiyor.'), { code: 'scope_mismatch' });
  }
  if (actionParts && explicitTimeframe != null && inheritedTimeframe
    && normalizeTimeframe(explicitTimeframe) !== normalizeTimeframe(inheritedTimeframe)) {
    throw Object.assign(new Error('AI eylemindeki zaman dilimi ve scope kapsamı eşleşmiyor.'), { code: 'scope_mismatch' });
  }
  const timeframe = normalizeTimeframe(explicitTimeframe ?? inheritedTimeframe ?? context.timeframe ?? 'D');
  // Scope yalnızca eski context parçasıysa canonicalScopeKey(context.scopeKey)
  // eski `#TF` parçasını fallback'ten üstün tutar ve açık timeframe'i
  // sessizce kaybetti. Hedefi zaten doğrulanmış symbol + timeframe'den
  // yeniden kur; request scope'u ise ayrı alan olarak koru.
  const scopeKey = canonicalScopeKey('', { symbol, timeframe });
  return { symbol, timeframe, scopeKey };
}

function kindOf(type, method) {
  if (method) return String(method).startsWith('draw') || ['clear_drawings', 'delete_drawings', 'undo_drawing'].includes(method)
    ? 'drawing' : method === 'run_pine' ? 'pine' : method === 'manage_alerts' ? 'alert'
      : method === 'toggle_watchlist' ? 'watchlist' : method === 'manage_indicators' ? 'indicator' : 'chart';
  if (['draw', 'sketch', 'erase', 'clear', 'level', 'style', 'visibility', 'lock', 'zorder', 'reorder', 'group', 'ungroup', 'delete'].includes(type)) return 'drawing';
  if (['indicator', 'remove_indicator'].includes(type)) return 'indicator';
  if (type === 'pine') return 'pine';
  if (['watch', 'watchlist'].includes(type)) return 'watchlist';
  if (['alert', 'alarm'].includes(type)) return 'alert';
  return 'chart';
}

/** AI action nesnesini, kalıcı alanlarını koruyarak canonical operation'a çevirir. */
export function normalizeAssistantAction(action = {}, context = {}) {
  if (!isObject(action)) throw Object.assign(new Error('AI eylemi nesne olmalı.'), { code: 'invalid_action' });
  const type = clean(action.type ?? action.kind ?? action.action, 60).toLowerCase();
  if (!type) throw Object.assign(new Error('AI eyleminde type gerekli.'), { code: 'invalid_action_type' });
  const { symbol, timeframe, scopeKey } = normalizeTarget(action, context);
  const normalized = {
    ...action,
    type,
    ...(symbol ? { symbol } : {}),
    timeframe,
    scopeKey,
  };
  // AI prompt'u ile offline parser farklı alan adları kullanabiliyor. Executor
  // sözleşmesi tek olduğu için canonical hedefi icra alanlarına da taşırız.
  if (type === 'symbol') normalized.ticker = String(action.ticker ?? action.symbol ?? action.assetId ?? action.varlik ?? action.id ?? symbol ?? '').replace(/^.*:/, '');
  if (type === 'asset') normalized.id = symbol || String(action.id ?? action.symbol ?? action.assetId ?? action.ticker ?? action.varlik ?? '');
  if (type === 'timeframe') normalized.tf = timeframe;
  // Model tarafından gelen meta/proposal alanları onay sözleşmesini taklit edemez.
  delete normalized.status;
  delete normalized.mutationApplied;
  delete normalized.proposalId;
  delete normalized.requestHash;
  delete normalized.approvalHash;
  return normalized;
}

export function normalizeAssistantActions(actions, context = {}) {
  const list = Array.isArray(actions) ? actions : [];
  if (!list.length) throw Object.assign(new Error('En az bir AI eylemi gerekir.'), { code: 'empty_actions' });
  if (list.length > MAX_ASSISTANT_OPERATIONS) {
    throw Object.assign(new Error(`Bir istekte en fazla ${MAX_ASSISTANT_OPERATIONS} işlem uygulanabilir.`), { code: 'too_many_actions' });
  }
  return list.map((action) => normalizeAssistantAction(action, context));
}

/** MCP method/params çiftini aynı operation biçimine çevirir. */
export function normalizeMcpOperation(method, params = {}, context = {}) {
  if (!clean(method)) throw Object.assign(new Error('MCP method gerekli.'), { code: 'invalid_method' });
  if (!isObject(params)) throw Object.assign(new Error('MCP params nesne olmalı.'), { code: 'invalid_params' });
  const { symbol, timeframe, scopeKey } = normalizeTarget(params, context, method);
  const canonicalParams = { ...params, ...(symbol ? { symbol } : {}) };
  // `tf` ve `timeframe` aynı hedefi ifade eder. Onay scope'ı hedefi 240
  // hesaplarken handler'a eski context zaman dilimini yazmak, onaylanan
  // işlemle uygulanan işlemi farklı yapar; ikisini birlikte canonicalize et.
  if (params.timeframe != null || params.tf != null || context.timeframe != null) {
    canonicalParams.timeframe = timeframe;
    if (params.tf != null) canonicalParams.tf = timeframe;
  }
  if (symbol) {
    for (const key of ['assetId', 'ticker', 'varlik']) {
      if (canonicalParams[key] != null) canonicalParams[key] = symbol;
    }
    if (['open_asset', 'symbol', 'asset'].includes(String(method).toLowerCase()) && canonicalParams.id != null) {
      canonicalParams.id = symbol;
    }
  }
  return {
    method: clean(method, 80),
    params: canonicalParams,
    symbol,
    timeframe,
    scopeKey,
  };
}

export function operationsFromAssistant(actions, context = {}) {
  return normalizeAssistantActions(actions, context);
}

export function operationsFromMcp(method, params, context = {}) {
  return [normalizeMcpOperation(method, params, context)];
}

export function inferProposalScope(operations, fallback = {}) {
  const firstWithScope = operations.find((operation) => operation.scopeKey && operation.scopeKey !== 'UNKNOWN#D');
  if (firstWithScope) return scopeDetails(firstWithScope.scopeKey, {
    symbol: firstWithScope.symbol, timeframe: firstWithScope.timeframe,
  });
  const symbol = fallback.symbol ?? operations[0]?.symbol ?? '';
  const timeframe = fallback.timeframe ?? operations[0]?.timeframe ?? 'D';
  return scopeDetails(fallback.scopeKey ?? '', { symbol: symbol || 'UNKNOWN', timeframe });
}

export function inferRequestScope(operations, fallback = {}) {
  if (fallback.scopeKey) return scopeDetails(fallback.scopeKey, {
    symbol: fallback.symbol ?? '', timeframe: fallback.timeframe ?? 'D',
  });
  if (fallback.symbol) return scopeDetails('', {
    symbol: fallback.symbol, timeframe: fallback.timeframe ?? 'D',
  });
  const first = operations.find((operation) => operation.scopeKey && operation.scopeKey !== 'UNKNOWN#D');
  if (first) return scopeDetails(first.scopeKey, { symbol: first.symbol, timeframe: first.timeframe });
  return { scopeKey: 'UNKNOWN#D', symbol: '', timeframe: 'D' };
}

export function proposalKind(operations) {
  const kinds = new Set(operations.map((operation) => kindOf(String(operation.type ?? '').toLowerCase(), operation.method)));
  return kinds.size === 1 ? [...kinds][0] : 'chart';
}

/** Salt okunur eylemler için proposal üretmez; mutating eylemler draft + awaiting_approval oluşturur. */
export function prepareAssistantProposal(actions, {
  source = 'chat', context = {}, commandId = null, ttlMs, now = Date.now(), random = Math.random,
} = {}) {
  if (!ASSISTANT_SOURCES.has(source)) throw Object.assign(new Error('Geçersiz assistant kaynağı.'), { code: 'invalid_source' });
  const operations = source === 'mcp' && !Array.isArray(actions)
    ? operationsFromMcp(actions.method, actions.params, context)
    : normalizeAssistantActions(actions, context);
  const classification = classifyOperations(operations);
  const scope = inferProposalScope(operations, context);
  const requestScope = inferRequestScope(operations, context);
  if (!classification.requiresApproval) {
    return { requiresApproval: false, operations, classification, proposal: null };
  }
  if (!requestScope.scopeKey || requestScope.scopeKey.startsWith('UNKNOWN#')) {
    throw Object.assign(new Error('Mutating işlem için aktif grafik kapsamı gerekli.'), { code: 'scope_unknown' });
  }
  const mutatingScopes = [...new Set(operations
    .filter((operation) => classifyOperation(operation).mutating)
    .map((operation) => operation.scopeKey)
    .filter(Boolean))];
  if (mutatingScopes.length > 1) {
    throw Object.assign(new Error('Tek proposal’da farklı sembol/zaman dilimi kapsamları birleştirilemez; işlemleri ayrı isteyin.'), { code: 'mixed_scope' });
  }
  const targetScope = !scope.scopeKey || scope.scopeKey.startsWith('UNKNOWN#') ? requestScope : scope;
  const proposal = createProposal({
    source, commandId, kind: proposalKind(operations), operations,
    symbol: targetScope.symbol, timeframe: targetScope.timeframe, scopeKey: targetScope.scopeKey,
    requestScopeKey: requestScope.scopeKey, now, ttlMs, random,
  });
  return {
    requiresApproval: true,
    operations,
    classification,
    proposal: requestApproval(proposal, { now }),
  };
}

export function assistantRequestHash(proposal) {
  return operationHash({ operations: proposal.operations, scopeKey: proposal.scopeKey });
}

/**
 * Ortak uygulama servisidir. request(), mutating işlemi asla executor'a vermez;
 * approve() yalnız hash/scope/TTL denetiminden sonra executor'ı bir kez çağırır.
 */
export class AssistantActionService {
  constructor({ store = null, executor, onProposal = null, onResult = null, now = () => Date.now() } = {}) {
    if (typeof executor !== 'function') throw new Error('AssistantActionService executor gerektirir.');
    this.store = store ?? new ProposalStore({ now });
    this.executor = executor;
    this.onProposal = onProposal;
    this.onResult = onResult;
    this.now = now;
    this.inflight = new Set();
  }

  notifyResult(proposal, result) {
    try { this.onResult?.(proposal, result); } catch { /* UI bildirimi state'i bozmaz */ }
  }

  async request(actions, options = {}) {
    if (options.signal?.aborted) {
      throw Object.assign(new Error('AI işlemi iptal edildi.'), { name: 'AbortError', code: 'aborted' });
    }
    const prepared = prepareAssistantProposal(actions, {
      source: options.source ?? 'chat', context: options.context ?? {},
      commandId: options.commandId ?? null, ttlMs: options.ttlMs, now: this.now(),
    });
    if (!prepared.requiresApproval) {
      const results = [];
      for (const operation of prepared.operations) {
        if (options.signal?.aborted) {
          throw Object.assign(new Error('AI işlemi iptal edildi.'), { name: 'AbortError', code: 'aborted' });
        }
        results.push(await this.executor(operation, { proposal: null, source: options.source ?? 'chat', signal: options.signal ?? null }));
      }
      if (options.signal?.aborted) {
        throw Object.assign(new Error('AI işlemi iptal edildi.'), { name: 'AbortError', code: 'aborted' });
      }
      return { status: 'executed', mutationApplied: false, results, operations: prepared.operations };
    }
    const commandId = options.commandId == null ? null : String(options.commandId);
    const existing = commandId ? this.store.getByCommand(commandId) : null;
    if (existing) {
      if (existing.requestHash !== prepared.proposal.requestHash
        || (existing.requestScopeKey ?? existing.scopeKey) !== prepared.proposal.requestScopeKey) {
        throw Object.assign(new Error('Aynı commandId farklı işlem içeriği veya kapsamıyla kullanılamaz.'), { code: 'command_conflict' });
      }
      if (['awaiting_approval', 'approved', 'applying'].includes(existing.status)) {
        return {
          status: existing.status === 'awaiting_approval' ? 'approval_required' : existing.status,
          mutationApplied: false, proposal: existing, proposalId: existing.id, commandId,
          expiresAt: new Date(existing.expiresAt).toISOString(), operations: existing.operations,
        };
      }
      return {
        status: existing.status, mutationApplied: existing.status === 'applied' && existing.mutationApplied === true,
        proposal: existing, proposalId: existing.id, commandId, result: existing.result ?? null,
        expiresAt: new Date(existing.expiresAt).toISOString(), operations: existing.operations,
      };
    }
    const stored = this.store.create(prepared.proposal);
    const proposal = this.store.requestApproval(stored.id, { now: this.now() });
    try { await this.onProposal?.(proposal); } catch { /* kart hatası onay akışını kilitlemez */ }
    return {
      status: 'approval_required', mutationApplied: false, proposal,
      proposalId: proposal.id, commandId: proposal.commandId,
      expiresAt: new Date(proposal.expiresAt).toISOString(), operations: proposal.operations,
    };
  }

  async approve(id, { approvalHash = null, scopeKey = null, signal = null } = {}) {
    if (this.inflight.has(String(id))) {
      throw Object.assign(new Error('Bu proposal zaten uygulanıyor.'), { code: 'proposal_inflight' });
    }
    const current = this.store.get(id);
    if (!current) throw Object.assign(new Error('Proposal bulunamadı.'), { code: 'proposal_not_found' });
    const expectedHash = approvalHash || current.approvalHash;
    if (expectedHash !== current.approvalHash) {
      throw Object.assign(new Error('Onay hash’i eşleşmiyor.'), { code: 'approval_hash_mismatch' });
    }
    const expectedRequestScope = current.requestScopeKey ?? current.scopeKey;
    // Hedef kapsam request kapsamından farklıysa onay kartı ya request
    // kapsamındayken hedefi açıkça onaylar ya da kullanıcı hedefe manuel
    // geçtikten sonra onaylar. Her iki durumda da üçüncü bir kapsam geçersizdir.
    if (scopeKey && scopeKey !== expectedRequestScope && scopeKey !== current.scopeKey) {
      throw Object.assign(new Error('Grafik kapsamı değişti.'), { code: 'scope_mismatch' });
    }
    this.inflight.add(String(id));
    try {
      this.store.approve(current.id, { approvalHash: current.approvalHash, now: this.now() });
      const applying = this.store.begin(current.id, { now: this.now() });
      if (signal?.aborted) throw Object.assign(new Error('Onay işlemi iptal edildi.'), { name: 'AbortError', code: 'aborted' });
      const result = await this.executor(applying.operations, { proposal: applying, source: applying.source, signal });
      if (signal?.aborted) throw Object.assign(new Error('Onay işlemi iptal edildi.'), { name: 'AbortError', code: 'aborted' });
      if (result?.ok === false) {
        throw Object.assign(new Error(result.error || 'Onaylanan işlem başarısız oldu.'), {
          code: result.code || 'operation_failed',
        });
      }
      const nestedResults = Array.isArray(result) ? result : Array.isArray(result?.results) ? result.results : [];
      const failedResult = nestedResults.find((item) => item?.ok === false || item?.aborted === true);
      if (failedResult) {
        throw Object.assign(new Error(failedResult.error || 'Onaylanan alt işlem başarısız oldu.'), {
          code: failedResult.code || 'operation_failed',
        });
      }
      const latest = this.store.get(current.id);
      if (latest?.status === 'rolled_back') {
        throw Object.assign(new Error('Transaction state’i geri aldığı için işlem tamamlanamadı.'), { code: 'transaction_rolled_back' });
      }
      const completed = latest?.status === 'applied'
        ? latest
        : this.store.complete(current.id, result ?? {}, { now: this.now() });
      const payload = {
        ok: true, status: 'applied',
        mutationApplied: completed?.status === 'applied' && completed?.mutationApplied === true,
        proposal: completed, result: result ?? null,
        partial: result?.partial === true || result?.report?.partial === true,
        ...(typeof result?.verified === 'boolean' ? { verified: result.verified } : {}),
      };
      this.notifyResult(completed, payload);
      return payload;
    } catch (error) {
      const latest = this.store.get(current.id);
      // Transaction restore hatasını rolled_back saymak güvenli değildir; bu
      // hatayı transaction kendi üstünde taşısın ve ikinci bir rollback denemesin.
      if (!error?.rollbackError && !error?.restoreError && latest
        && !['rolled_back', 'applied', 'cancelled', 'expired'].includes(latest.status)) {
        try {
          if (latest.status === 'applying') {
            this.store.rollback(current.id, { error: error?.message || String(error) }, { now: this.now() });
          } else if (latest.status === 'approved') {
            if (this.now() >= Number(latest.expiresAt)) this.store.expire(current.id, { now: this.now() });
            else this.store.cancel(current.id, { now: this.now() });
          }
        } catch (proposalError) {
          error.proposalRollbackError = proposalError;
        }
      }
      this.notifyResult(this.store.get(current.id), {
        ok: false, error: error?.message || String(error),
        ...(error?.rollbackError || error?.restoreError ? { rollbackError: true } : {}),
      });
      throw error;
    } finally {
      this.inflight.delete(String(id));
    }
  }

  reject(id, reason = 'Kullanıcı reddetti.') {
    const proposal = this.store.reject(id, { now: this.now() });
    const payload = { ok: true, status: 'rejected', mutationApplied: false, proposal, reason };
    this.notifyResult(proposal, payload);
    return payload;
  }

  cancel(id, reason = 'Kullanıcı iptal etti.') {
    const proposal = this.store.cancel(id, { now: this.now() });
    const payload = { ok: true, status: 'cancelled', mutationApplied: false, proposal, reason };
    this.notifyResult(proposal, payload);
    return payload;
  }

  expire(id) {
    const proposal = this.store.expire(id, { now: this.now() });
    const payload = { ok: true, status: 'expired', mutationApplied: false, proposal };
    this.notifyResult(proposal, payload);
    return payload;
  }

  get(id) { return this.store.get(id); }
  list() { return this.store.list(); }
  expireDue() {
    const expired = this.store.expireDue();
    for (const proposal of expired) {
      this.notifyResult(proposal, {
        ok: true, status: 'expired', mutationApplied: false, proposal,
        reason: 'proposal_expired',
      });
    }
    return expired;
  }
}

export { APPROVAL_PROTOCOL_VERSION, ProposalStore };
