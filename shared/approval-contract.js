// Borsam AI/MCP approval sözleşmesi. DOM, ağ veya Vela bağımlılığı yoktur.
// Kök Worker ve Android/Web istemcisi aynı pure modülü kullanır.

export const APPROVAL_PROTOCOL_VERSION = '2026-12-27.1';
export const DEFAULT_PROPOSAL_TTL_MS = 10 * 60 * 1000;

export const PROPOSAL_STATUSES = Object.freeze([
  'draft', 'awaiting_approval', 'approved', 'applying', 'applied',
  'rejected', 'cancelled', 'expired', 'rolled_back',
]);
export const TERMINAL_PROPOSAL_STATUSES = new Set([
  'applied', 'rejected', 'cancelled', 'expired', 'rolled_back',
]);

const READ_ONLY_METHODS = new Set([
  'get_phone_status', 'get_watchlist', 'proxy_yahoo', 'get_chart_state',
  'get_pine_output', 'list_drawings',
]);
const MUTATING_METHODS = new Set([
  'draw_layer', 'draw_custom_sketch', 'clear_drawings',
  'delete_drawings', 'undo_drawing', 'manage_replay',
  'manage_indicators', 'run_pine', 'toggle_watchlist', 'manage_alerts',
]);
// v7.9: GÖRÜNÜM komutları veri değiştirmez, tek dokunuşla geri alınır (hisse/zaman
// dilimi değiştirmek kayıtlı veriye dokunmaz). Onay kartı istemezler; aksi halde
// ajan her varlık/zaman dilimi geçişinde kullanıcıyı bekletiyordu.
const NAVIGATION_METHODS = new Set(['open_asset', 'set_viewport']);
// Tam Kontrol profili: izin verilen tüm komutları ajan kendisi uygular.
export const APPROVAL_BYPASS_PROFILE = 'full';
const READ_ONLY_ACTION_TYPES = new Set([
  'market_summary', 'scorecard', 'bulk_summary', 'mtf', 'ask', 'quote',
  'candles', 'scan', 'analysis', 'chart_state', 'list_drawings',
]);
// v7.9: uygulama içi asistanın "hisse/zaman dilimi/görünüm değiştir" eylemleri de
// gezinmedir: kayıtlı veriye dokunmaz, onay kartı açmadan uygulanır.
const NAVIGATION_ACTION_TYPES = new Set(['symbol', 'asset', 'timeframe', 'viewport']);
const MUTATING_ACTION_TYPES = new Set([
  'draw', 'sketch', 'erase', 'clear', 'level', 'style', 'visibility', 'lock', 'zorder', 'reorder', 'group', 'ungroup', 'delete', 'indicator', 'remove_indicator',
  'symbol', 'asset', 'timeframe', 'pine', 'watch', 'watchlist', 'alert',
  'alarm', 'viewport', 'replay', 'theme',
]);

export function normalizeTimeframe(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw) return 'D';
  if (/^(1?D|1?G)$/.test(raw)) return 'D';
  if (/^(1?W|1?HFT)$/.test(raw)) return 'W';
  if (/^(1?M|1?AY)$/.test(raw)) return 'M';
  const match = raw.match(/^(\d+)\s*(M|MIN|DK|H|SA)$/);
  if (match) {
    const n = Number(match[1]);
    if (match[2] === 'H' || match[2] === 'SA') return String(n * 60);
    return String(n);
  }
  if (/^\d+(?:\.\d+)?$/.test(raw)) return String(Number(raw));
  return raw;
}

/** Mevcut uygulama scope anahtarıyla uyumlu: BIST:THYAO#D. */
export function normalizeScope(symbol, timeframe = 'D') {
  const sym = String(symbol ?? '').trim().toUpperCase();
  return `${sym || 'UNKNOWN'}#${normalizeTimeframe(timeframe)}`;
}

export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return JSON.stringify(String(value));
  return JSON.stringify(value) ?? 'null';
}

/** Deterministik, kriptografik olmayan ama sözleşme içi yeterince kararlı FNV-1a hash. */
export function hashString(value) {
  const text = String(value ?? '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function operationHash(operations) {
  return hashString(stableStringify(operations));
}

function methodOperation(method, params = {}) {
  const name = String(method ?? '').trim();
  const action = String(params?.action ?? '').toLowerCase();
  if (name === 'manage_alerts' && action === 'list') return { mutating: false, kind: 'alert_read', method: name };
  if (name === 'manage_indicators' && action === 'list') return { mutating: false, kind: 'indicator_read', method: name };
  if (name === 'manage_replay' && action === 'state') return { mutating: false, kind: 'replay_read', method: name };
  if (name === 'capture_chart_image' && !params?.applyViewport) return { mutating: false, kind: 'frame_read', method: name };
  if (READ_ONLY_METHODS.has(name)) return { mutating: false, kind: 'device_read', method: name };
  if (NAVIGATION_METHODS.has(name)) return { mutating: false, kind: 'navigation', method: name };
  if (MUTATING_METHODS.has(name)) {
    const kind = name.startsWith('draw') || ['clear_drawings', 'delete_drawings', 'undo_drawing'].includes(name)
      ? 'drawing' : name === 'run_pine' ? 'pine' : name === 'manage_alerts' ? 'alert'
        : name === 'toggle_watchlist' ? 'watchlist' : name === 'manage_indicators' ? 'indicator' : 'chart';
    return { mutating: true, kind, method: name, reason: 'mcp_mutating_method' };
  }
  // Yeni bir telefon metodu eklenirse güvenlik varsayılanı fail-closed olur.
  return { mutating: true, kind: 'unknown', method: name, reason: 'unknown_operation' };
}

/**
 * AI action veya MCP method/params çiftini sınıflandırır.
 * Bilinmeyen eylem güvenlik için mutating kabul edilir.
 */
export function classifyOperation(operation = {}) {
  if (operation?.method || operation?.tool && !operation?.type) {
    return methodOperation(operation.method ?? operation.tool, operation.params ?? operation);
  }
  const type = String(operation?.type ?? operation?.kind ?? '').trim().toLowerCase();
  if (READ_ONLY_ACTION_TYPES.has(type)) return { mutating: false, kind: type || 'read', type };
  if (NAVIGATION_ACTION_TYPES.has(type)) return { mutating: false, kind: 'navigation', type };
  if (MUTATING_ACTION_TYPES.has(type)) {
    const kind = ['draw', 'sketch', 'erase', 'clear', 'level', 'style', 'visibility', 'lock', 'zorder', 'reorder', 'group', 'ungroup', 'delete'].includes(type) ? 'drawing'
      : ['indicator', 'remove_indicator'].includes(type) ? 'indicator'
        : ['pine'].includes(type) ? 'pine'
          : ['watch', 'watchlist'].includes(type) ? 'watchlist'
            : ['alert', 'alarm'].includes(type) ? 'alert' : 'chart';
    return { mutating: true, kind, type, reason: 'ai_mutating_action' };
  }
  return { mutating: true, kind: 'unknown', type, reason: 'unknown_operation' };
}

/**
 * Onay gerekiyor mu? (profil + sınıflandırma)
 * - `full` (Tam Kontrol): ajan, izinli her komutu kullanıcı onayı beklemeden uygular.
 * - `readonly` / `chart_alert`: yalnızca gerçek mutasyonlar onay kartına düşer;
 *   gezinme (open_asset / set_viewport) onay istemez.
 * Bilinmeyen metodun sınıflandırması mutating olduğu için fail-closed kalır.
 */
export function requiresApproval({ permission = 'chart_alert', method = '', params = {}, operation = null } = {}) {
  const operationInfo = operation ?? classifyOperation({ method, params });
  if (!operationInfo?.mutating) return false;
  return permission !== APPROVAL_BYPASS_PROFILE;
}

export function classifyOperations(operations = []) {
  const list = Array.isArray(operations) ? operations : [];
  const classified = list.map((operation, index) => ({
    operation, index, ...classifyOperation(operation),
  }));
  return {
    operations: classified,
    requiresApproval: classified.some((item) => item.mutating),
    mutatingCount: classified.filter((item) => item.mutating).length,
    readOnlyCount: classified.filter((item) => !item.mutating).length,
  };
}

function makeId(prefix, now, random = Math.random) {
  return `${prefix}_${Number(now).toString(36)}_${Math.floor(random() * 0x100000000).toString(36)}`;
}

/** Yeni proposal; id/now/random injection testleri deterministik yapar. */
export function createProposal({
  id = null, commandId = null, source = 'chat', kind = 'chart', operations = [],
  symbol = '', timeframe = 'D', scopeKey = null, requestScopeKey = null, expiresAt = null, now = Date.now(),
  ttlMs = DEFAULT_PROPOSAL_TTL_MS, random = Math.random,
} = {}) {
  const list = Array.isArray(operations) ? operations : [];
  if (!list.length) throw Object.assign(new Error('Proposal için en az bir işlem gerekir.'), { code: 'empty_operations' });
  if (!['chat', 'offline', 'mcp', 'manual'].includes(source)) {
    throw Object.assign(new Error('Geçersiz proposal kaynağı.'), { code: 'invalid_source' });
  }
  const classification = classifyOperations(list);
  if (!classification.requiresApproval && source !== 'manual') {
    throw Object.assign(new Error('Salt okunur işlem için proposal gerekmez.'), { code: 'read_only_operation' });
  }
  const scope = scopeKey || normalizeScope(symbol, timeframe);
  const requestScope = requestScopeKey || scope;
  const requestHash = operationHash({ operations: list, scopeKey: scope });
  const proposalId = id || makeId('pr', now, random);
  const expires = expiresAt != null && Number.isFinite(Number(expiresAt)) ? Number(expiresAt) : Number(now) + Number(ttlMs);
  return {
    id: proposalId,
    commandId: commandId ? String(commandId) : null,
    source,
    kind,
    operations: list,
    scopeKey: scope,
    requestScopeKey: requestScope,
    requestHash,
    approvalHash: hashString(`${requestHash}|${scope}|${requestScope}`),
    status: 'draft',
    createdAt: Number(now),
    expiresAt: expires,
    approvedAt: null,
    appliedAt: null,
    rollbackToken: null,
    mutationApplied: false,
    classification: {
      requiresApproval: classification.requiresApproval,
      mutatingCount: classification.mutatingCount,
      readOnlyCount: classification.readOnlyCount,
    },
  };
}

const TRANSITIONS = {
  draft: new Set(['awaiting_approval', 'rejected', 'cancelled', 'expired']),
  awaiting_approval: new Set(['approved', 'rejected', 'cancelled', 'expired']),
  approved: new Set(['applying', 'rejected', 'cancelled', 'expired']),
  // Uygulama başladığında TTL, geri alınamayan bir mutasyonu ortada bırakmaz.
  // Uygulama başladıysa "cancelled" ile mutationApplied=false iddia edilemez;
  // tek güvenli terminal yol, transaction'ın doğrulanmış rolled_back sonucudur.
  applying: new Set(['applied', 'rolled_back']),
  applied: new Set(), rejected: new Set(), cancelled: new Set(), expired: new Set(), rolled_back: new Set(),
};

export function transitionProposal(proposal, nextStatus, { now = Date.now(), approvalHash = null } = {}) {
  if (!proposal || !PROPOSAL_STATUSES.includes(proposal.status)) {
    throw Object.assign(new Error('Geçersiz proposal.'), { code: 'invalid_proposal' });
  }
  if (!PROPOSAL_STATUSES.includes(nextStatus)) {
    throw Object.assign(new Error('Geçersiz proposal durumu.'), { code: 'invalid_status' });
  }
  if (!TRANSITIONS[proposal.status]?.has(nextStatus)) {
    throw Object.assign(new Error(`Geçersiz durum geçişi: ${proposal.status} → ${nextStatus}`), { code: 'invalid_transition' });
  }
  if (nextStatus === 'approved' && approvalHash !== proposal.approvalHash) {
    throw Object.assign(new Error('Onay hash’i proposal ile eşleşmiyor.'), { code: 'approval_hash_mismatch' });
  }
  if (['approved', 'applying', 'rejected', 'cancelled'].includes(nextStatus) && Number(now) >= Number(proposal.expiresAt)) {
    throw Object.assign(new Error('Proposal süresi doldu.'), { code: 'proposal_expired' });
  }
  return {
    ...proposal,
    status: nextStatus,
    ...(nextStatus === 'approved' ? { approvedAt: Number(now) } : {}),
    ...(nextStatus === 'applied' ? { appliedAt: Number(now), mutationApplied: true } : {}),
  };
}

export function requestApproval(proposal, options = {}) {
  return transitionProposal(proposal, 'awaiting_approval', options);
}

export function approveProposal(proposal, options = {}) {
  let next = proposal;
  if (next.status === 'draft') next = requestApproval(next, options);
  return transitionProposal(next, 'approved', options);
}

export function rejectProposal(proposal, options = {}) {
  if (proposal.status === 'draft') proposal = requestApproval(proposal, options);
  return transitionProposal(proposal, 'rejected', options);
}

export function cancelProposal(proposal, options = {}) {
  return transitionProposal(proposal, 'cancelled', options);
}

export function expireProposal(proposal, { now = Date.now() } = {}) {
  if (Number(now) < Number(proposal.expiresAt)) {
    throw Object.assign(new Error('Proposal süresi henüz dolmadı.'), { code: 'proposal_not_expired' });
  }
  if (TERMINAL_PROPOSAL_STATUSES.has(proposal.status)) return proposal;
  return transitionProposal(proposal, 'expired', { now });
}

export function beginProposal(proposal, options = {}) {
  return transitionProposal(proposal, 'applying', options);
}

export function completeProposal(proposal, result = {}, options = {}) {
  const next = transitionProposal(proposal, 'applied', options);
  return { ...next, result, rollbackToken: result.rollbackToken ?? next.rollbackToken };
}

export function rollbackProposal(proposal, result = {}, options = {}) {
  const next = transitionProposal(proposal, 'rolled_back', options);
  return { ...next, mutationApplied: false, result };
}

export function assertProposalApproval(proposal, {
  scopeKey = null, requestHash = null, now = Date.now(),
} = {}) {
  const approved = proposal?.status === 'approved'
    || (proposal?.status === 'applying' && Number.isFinite(Number(proposal?.approvedAt)) && proposal?.mutationApplied !== true);
  if (!approved) {
    throw Object.assign(new Error('Proposal kullanıcı onayı bekliyor.'), { code: 'approval_required' });
  }
  if (Number(now) >= Number(proposal.expiresAt)) {
    throw Object.assign(new Error('Proposal süresi doldu.'), { code: 'proposal_expired' });
  }
  const expectedRequestScope = proposal.requestScopeKey ?? proposal.scopeKey;
  if (scopeKey && expectedRequestScope !== scopeKey) {
    throw Object.assign(new Error('Grafik kapsamı değişti; onay geçersiz.'), { code: 'scope_mismatch' });
  }
  const actualRequestHash = operationHash({ operations: proposal.operations ?? [], scopeKey: proposal.scopeKey });
  if (proposal.requestHash !== actualRequestHash || (requestHash && proposal.requestHash !== requestHash)) {
    throw Object.assign(new Error('İşlem içeriği değişti; onay geçersiz.'), { code: 'request_hash_mismatch' });
  }
  const expectedApprovalHash = hashString(`${actualRequestHash}|${proposal.scopeKey}|${expectedRequestScope}`);
  if (proposal.approvalHash !== expectedApprovalHash) {
    throw Object.assign(new Error('Onay hash’i proposal ile eşleşmiyor.'), { code: 'approval_hash_mismatch' });
  }
  return true;
}

export function approvalRequiredPayload(proposal) {
  return {
    status: 'approval_required',
    mutationApplied: false,
    proposalId: proposal.id,
    commandId: proposal.commandId,
    expiresAt: new Date(proposal.expiresAt).toISOString(),
    scopeKey: proposal.scopeKey,
    requestScopeKey: proposal.requestScopeKey ?? proposal.scopeKey,
    summary: `${proposal.classification?.mutatingCount ?? 0} kalıcı işlem · onay bekleniyor`,
  };
}

const PROPOSAL_PAYLOAD_STATUSES = new Set(['approval_required', ...PROPOSAL_STATUSES]);
const PROPOSAL_CONTAINER_KEYS = ['data', 'result', 'payload', 'proposal'];

/**
 * Telefon/RPC/MCP zarfları farklı katmanlarda proposal alanlarını taşıyabilir.
 * Yalnız ilk bulunan zarfa güvenmek yerine, derin ve sınırlı bir tarama yapar.
 * Döngüsel nesnelere ve büyük payload'ların diğer alanlarına girilmez.
 */
export function proposalPayloadCandidates(payload) {
  const candidates = [];
  const seen = new Set();
  const visit = (item, depth) => {
    if (!item || typeof item !== 'object' || depth > 6 || seen.has(item)) return;
    seen.add(item);
    if (item.proposalId && PROPOSAL_PAYLOAD_STATUSES.has(item.status)) candidates.push(item);
    for (const key of PROPOSAL_CONTAINER_KEYS) visit(item[key], depth + 1);
  };
  visit(payload, 0);
  return candidates;
}

/**
 * İç içe relay/MCP zarflarını tek canonical proposal payload'ına indirger.
 * Farklı proposal/command kimlikleri, durumlar veya mutation bayrakları sessizce
 * seçilmez; `proposalError` ile fail-closed hata işareti taşır.
 */
export function canonicalProposalPayload(payload) {
  const candidates = proposalPayloadCandidates(payload);
  if (!candidates.length) return null;
  const first = candidates[0];
  const ids = new Set(candidates.map((item) => String(item.proposalId)));
  const statuses = new Set(candidates.map((item) => item.status));
  const commands = new Set(candidates
    .map((item) => item.commandId)
    .filter((value) => value !== undefined && value !== null)
    .map((value) => String(value)));
  const flags = candidates
    .map((item) => item.mutationApplied)
    .filter((value) => typeof value === 'boolean');
  let proposalError = first.proposalError || null;
  if (ids.size !== 1) proposalError = 'proposal_invalid';
  else if (commands.size > 1) proposalError = 'proposal_command_mismatch';
  else if (statuses.size !== 1) proposalError = 'proposal_mutation_unconfirmed';

  const status = first.status;
  if (!proposalError && status === 'applied') {
    // Applied, yalnız bütün açık bayrakların true olduğu durumda güvenlidir.
    if (!flags.length || flags.some((value) => value !== true)) proposalError = 'proposal_mutation_unconfirmed';
  } else if (!proposalError && flags.some((value) => value === true)) {
    proposalError = 'proposal_mutation_unconfirmed';
  }

  const canonical = { ...first };
  // Dış zarfın hesapladığı alanlar içteki eski kopyadan düşmesin. Çelişki
  // varsa zaten proposalError var; eksik alanlar yalnız tutarlı kayıtlardan alınır.
  for (const key of ['commandId', 'expiresAt', 'partial']) {
    if (canonical[key] === undefined || canonical[key] === null) {
      const source = candidates.find((item) => item[key] !== undefined && item[key] !== null);
      if (source) canonical[key] = source[key];
    }
  }
  for (const key of ['statusUnconfirmed', 'connectionClosed', 'ttlExpired']) {
    if (candidates.some((item) => item[key] === true)) canonical[key] = true;
  }
  if (!proposalError && flags.length) {
    if (status === 'applied' && flags.every((value) => value === true)) canonical.mutationApplied = true;
    if (status !== 'applied' && flags.every((value) => value === false)) canonical.mutationApplied = false;
  }
  if (proposalError) canonical.proposalError = proposalError;
  else delete canonical.proposalError;
  return canonical;
}

/** Telefon reply’si, MCP envelope veya relay result içinde proposal zarfını tanır. */
export function isProposalStatusPayload(payload) {
  return proposalPayloadCandidates(payload).length > 0;
}

/** Telefon reply’si, MCP envelope veya relay result içinde approval zarfını tanır. */
export function isApprovalRequiredPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const candidates = proposalPayloadCandidates(payload);
  if (candidates.some((item) => item.status === 'approval_required')) return true;
  // Eski hata/zarf biçimlerinde proposalId bulunmayabilir; mevcut işaretleri
  // ayrıca tanıyıp async approval kapısını açık tutuyoruz.
  const visit = (item, depth = 0, seen = new Set()) => {
    if (!item || typeof item !== 'object' || depth > 6 || seen.has(item)) return false;
    seen.add(item);
    if (item.status === 'approval_required' || item.code === 'approval_required'
      || item.errorInfo?.code === 'approval_required' || item.meta?.approvalRequired === true) return true;
    return PROPOSAL_CONTAINER_KEYS.some((key) => visit(item[key], depth + 1, seen));
  };
  return visit(payload);
}

export function proposalStatusPayload(proposal, result = null) {
  return {
    status: proposal.status,
    proposalId: proposal.id,
    commandId: proposal.commandId,
    mutationApplied: proposal.status === 'applied' && proposal.mutationApplied === true,
    ...(result ? { result } : {}),
  };
}
