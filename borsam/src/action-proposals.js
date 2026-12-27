// Uygulama tarafındaki proposal deposu. Saf state machine shared modüldedir;
// bu sınıf yalnız bellek içi kayıt, command korelasyonu ve UI bildirimi tutar.
import {
  DEFAULT_PROPOSAL_TTL_MS,
  approveProposal as approveShared,
  beginProposal as beginShared,
  cancelProposal as cancelShared,
  completeProposal as completeShared,
  createProposal,
  expireProposal as expireShared,
  rejectProposal as rejectShared,
  requestApproval as requestShared,
  rollbackProposal as rollbackShared,
  transitionProposal,
} from '../../shared/approval-contract.js';

const clone = (value) => JSON.parse(JSON.stringify(value));

export class ProposalStore {
  constructor({ now = () => Date.now(), random = Math.random, ttlMs = DEFAULT_PROPOSAL_TTL_MS, onChange = null } = {}) {
    this.now = now;
    this.random = random;
    this.ttlMs = ttlMs;
    this.onChange = onChange;
    this.proposals = new Map();
    this.byCommand = new Map();
  }

  emit(proposal) {
    try { this.onChange?.(clone(proposal)); } catch { /* UI hatası proposal akışını durdurmaz */ }
  }

  create(input = {}) {
    const proposal = createProposal({
      ...input,
      now: this.now(),
      ttlMs: input.ttlMs ?? this.ttlMs,
      random: this.random,
    });
    this.proposals.set(proposal.id, proposal);
    if (proposal.commandId) this.byCommand.set(proposal.commandId, proposal.id);
    this.emit(proposal);
    return clone(proposal);
  }

  get(id) {
    const proposal = this.proposals.get(String(id ?? ''));
    return proposal ? clone(proposal) : null;
  }

  getByCommand(commandId) {
    const id = this.byCommand.get(String(commandId ?? ''));
    return id ? this.get(id) : null;
  }

  require(id) {
    const proposal = this.proposals.get(String(id ?? ''));
    if (!proposal) throw Object.assign(new Error('Proposal bulunamadı.'), { code: 'proposal_not_found' });
    return proposal;
  }

  update(id, updater) {
    const current = this.require(id);
    const next = typeof updater === 'function' ? updater(current) : updater;
    if (!next || next.id !== current.id) throw Object.assign(new Error('Proposal kimliği değişemez.'), { code: 'invalid_proposal' });
    this.proposals.set(next.id, next);
    if (next.commandId) this.byCommand.set(next.commandId, next.id);
    this.emit(next);
    return clone(next);
  }

  requestApproval(id, options = {}) {
    return this.update(id, (p) => requestShared(p, { now: this.now(), ...options }));
  }

  approve(id, options = {}) {
    return this.update(id, (p) => approveShared(p, { now: this.now(), ...options }));
  }

  reject(id, options = {}) {
    return this.update(id, (p) => rejectShared(p, { now: this.now(), ...options }));
  }

  cancel(id, options = {}) {
    return this.update(id, (p) => cancelShared(p, { now: this.now(), ...options }));
  }

  begin(id, options = {}) {
    return this.update(id, (p) => beginShared(p, { now: this.now(), ...options }));
  }

  complete(id, result = {}, options = {}) {
    return this.update(id, (p) => completeShared(p, result, { now: this.now(), ...options }));
  }

  rollback(id, result = {}, options = {}) {
    return this.update(id, (p) => rollbackShared(p, result, { now: this.now(), ...options }));
  }

  transition(id, status, options = {}) {
    return this.update(id, (p) => transitionProposal(p, status, { now: this.now(), ...options }));
  }

  expire(id, options = {}) {
    return this.update(id, (p) => expireShared(p, { now: this.now(), ...options }));
  }

  expireDue() {
    const expired = [];
    for (const proposal of [...this.proposals.values()]) {
      if (!['applied', 'rejected', 'cancelled', 'expired', 'rolled_back', 'applying'].includes(proposal.status)
        && this.now() >= proposal.expiresAt) {
        expired.push(this.expire(proposal.id));
      }
    }
    return expired;
  }

  list() {
    return [...this.proposals.values()].map(clone);
  }

  clear() {
    this.proposals.clear();
    this.byCommand.clear();
  }
}

export {
  approveProposal,
  assertProposalApproval,
  classifyOperation,
  classifyOperations,
  createProposal,
  isApprovalRequiredPayload,
  normalizeScope,
  operationHash,
  proposalStatusPayload,
  requestApproval,
} from '../../shared/approval-contract.js';
