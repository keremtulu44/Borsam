// Scope-lock + snapshot + compensating rollback transaction katmanı.
// Vela/DOM adapter'ları capture/restore/persist/verify callback'leri ile enjekte edilir.
import {
  assertProposalApproval,
  beginProposal,
  completeProposal,
  operationHash,
  rollbackProposal,
  stableStringify,
} from '../../shared/approval-contract.js';
import { abortError } from './drawing-motion.js';
import { newDrawingIds } from './drawing-model.js';

const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
const makeError = (message, code, extra = {}) => Object.assign(new Error(message), { code, ...extra });

export class DrawingTransactionManager {
  constructor({
    capture,
    restore,
    persist,
    verify = async (_context, report) => report,
    assertScope = null,
    getScope = null,
    onPersistenceChange = () => {},
    proposalStore = null,
    snapshotClone = clone,
    now = () => Date.now(),
    idFactory = () => `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
  } = {}) {
    if (typeof capture !== 'function' || typeof restore !== 'function' || typeof persist !== 'function') {
      throw new Error('DrawingTransactionManager capture/restore/persist adapter’ları gerektirir.');
    }
    this.capture = capture;
    this.restore = restore;
    this.persist = persist;
    this.verify = verify;
    this.assertScope = typeof assertScope === 'function' ? assertScope : null;
    this.getScope = typeof getScope === 'function' ? getScope : null;
    this.onPersistenceChange = onPersistenceChange;
    // Function formu, AI ve MCP'nin ayrı ProposalStore'larını aynı manager'da
    // güvenli biçimde seçmeye izin verir.
    this.proposalStore = proposalStore;
    this.snapshotClone = typeof snapshotClone === 'function' ? snapshotClone : clone;
    this.now = now;
    this.idFactory = idFactory;
    this.active = new Map();
    this.persistenceDepth = 0;
  }

  storeFor(proposal = null) {
    return typeof this.proposalStore === 'function' ? this.proposalStore(proposal) : this.proposalStore;
  }

  async captureScope(scopeKey, { snapshotType = 'drawing' } = {}) {
    const snapshot = await this.capture(scopeKey, { snapshotType });
    return this.snapshotClone(snapshot ?? { drawings: [], owned: {} });
  }

  suspendPersistence(info = {}) {
    this.persistenceDepth += 1;
    if (this.persistenceDepth === 1) this.onPersistenceChange(false, info);
  }

  resumePersistence(info = {}) {
    this.persistenceDepth = Math.max(0, this.persistenceDepth - 1);
    if (this.persistenceDepth === 0) this.onPersistenceChange(true, info);
  }

  async changeProposal(id, action, result = null, proposal = null, options = {}) {
    const store = this.storeFor(proposal);
    if (!id || !store) return null;
    const current = store.get(id);
    if (!current) throw makeError('Proposal deposunda kayıt bulunamadı.', 'proposal_not_found');
    if (action === 'begin') {
      if (current.status === 'applying') return current;
      return store.begin(id, options);
    }
    if (action === 'complete') {
      if (current.status === 'applied') return current;
      return store.complete(id, result ?? {}, options);
    }
    if (action === 'rollback') {
      if (current.status === 'rolled_back') return current;
      return store.rollback(id, result ?? {}, options);
    }
    return null;
  }

  checkScope(scopeKey) {
    if (this.getScope) {
      const current = this.getScope();
      // allowedScopeKeys yalnızca kilit/proposal ilişkisini taşır; aktif
      // snapshot'ın kapsamı dışında bir grafiğe geçişe izin vermez.
      if (!current || current !== scopeKey) {
        throw makeError('Grafik kapsamı değişti; onay/transaction geçersiz.', 'scope_mismatch');
      }
      return current;
    }
    if (this.assertScope && !this.assertScope(scopeKey)) {
      throw makeError('Grafik kapsamı değişti; onay/transaction geçersiz.', 'scope_mismatch');
    }
    return scopeKey;
  }

  canTouchScope(scopeKey) {
    try {
      this.checkScope(scopeKey);
      return true;
    } catch {
      return false;
    }
  }

  async execute({
    scopeKey,
    requestScopeKey = scopeKey,
    allowedScopeKeys = [],
    operations = [],
    source = 'manual',
    proposal = null,
    apply,
    signal = null,
    requestHash = null,
    preSnapshot = null,
    snapshotType = 'drawing',
    returnScopeKey = null,
    activateScope = null,
  } = {}) {
    if (!scopeKey) throw makeError('Transaction scope gerekli.', 'scope_required');
    if (typeof apply !== 'function') throw makeError('Transaction apply callback’i gerekli.', 'apply_required');
    if (returnScopeKey && returnScopeKey !== scopeKey && typeof activateScope !== 'function') {
      throw makeError('Rollback kapsam dönüşü için scope aktivasyon adapter’ı gerekli.', 'scope_return_adapter_required');
    }
    const requestKey = requestScopeKey || scopeKey;
    const involvedScopes = [...new Set([scopeKey, requestKey, ...(Array.isArray(allowedScopeKeys) ? allowedScopeKeys : [allowedScopeKeys])].filter(Boolean))];
    if (involvedScopes.some((key) => this.active.has(key))) {
      throw makeError('Bu kapsamda başka bir transaction sürüyor.', 'transaction_conflict');
    }
    if (signal?.aborted) throw abortError();

    const controller = new AbortController();
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener?.('abort', onAbort, { once: true });
    const transactionId = this.idFactory();
    const context = {
      transactionId,
      scopeKey,
      source,
      proposal,
      operations,
      requestScopeKey: requestKey,
      allowedScopeKeys: new Set(involvedScopes),
      signal: controller.signal,
      createdIds: new Set(),
      deletedIds: new Set(),
      beforeIds: new Set(),
      snapshot: null,
      snapshotType,
      // `returnScopeKey`, onaylanan hedefe geçiş yapılan transaction'larda
      // rollback sonrası dönülecek gerçek kapsamı taşır. Commit'te kullanılmaz.
      returnScopeKey: returnScopeKey || null,
    };
    const record = {
      transactionId, controller, scopeKey, requestScopeKey: requestKey,
      allowedScopeKeys: new Set(involvedScopes),
    };
    for (const key of involvedScopes) this.active.set(key, record);
    let snapshot = null;
    let proposalBegun = false;
    let workingProposal = proposal;
    let validatedRequestHash = null;
    let persistenceSuspended = false;
    try {
      persistenceSuspended = true;
      this.suspendPersistence({ transactionId, scopeKey });
      // Açıkça izin verilen request→target geçişini, per-scope lock'ları
      // alındıktan sonra yap. Böylece iki kapsam geçişi aynı grafiği
      // yarış içinde değiştiremez; ilk checkScope hedefi doğrular.
      if (returnScopeKey && returnScopeKey !== scopeKey && activateScope && this.getScope?.() !== scopeKey) {
        await activateScope(scopeKey);
      }
      this.checkScope(scopeKey);
      if (source !== 'manual') {
        if (!workingProposal) throw makeError('AI/MCP işlemi için kullanıcı onayı gerekir.', 'approval_required');
        if (workingProposal.scopeKey !== scopeKey) {
          throw makeError('Proposal kapsamı hedef grafik kapsamıyla eşleşmiyor.', 'scope_mismatch');
        }
        if (workingProposal.requestScopeKey && workingProposal.requestScopeKey !== requestKey) {
          throw makeError('İstek kapsamı proposal kapsamıyla eşleşmiyor.', 'scope_mismatch');
        }

        // ProposalStore kullanılan akışta store canonical durumdur; service ve
        // transaction aynı kaydı iki kez terminal duruma geçirmez.
        const store = this.storeFor(workingProposal);
        if (store) {
          const stored = store.get(workingProposal.id);
          if (!stored) throw makeError('Onay proposal’ı bulunamadı.', 'proposal_not_found');
          if (stored.requestHash !== workingProposal.requestHash
            || stored.approvalHash !== workingProposal.approvalHash
            || stored.scopeKey !== workingProposal.scopeKey
            || (stored.requestScopeKey ?? stored.scopeKey) !== (workingProposal.requestScopeKey ?? workingProposal.scopeKey)) {
            throw makeError('Proposal kopyası deposuyla eşleşmiyor.', 'proposal_mismatch');
          }
          workingProposal = stored;
        }
        const actualRequestHash = operationHash({ operations, scopeKey: workingProposal.scopeKey });
        if (requestHash && requestHash !== actualRequestHash) {
          throw makeError('İşlem içeriği onay hash’iyle eşleşmiyor.', 'request_hash_mismatch');
        }
        if (stableStringify(workingProposal.operations ?? []) !== stableStringify(operations)) {
          throw makeError('Onaylanan işlem içeriği transaction operations ile eşleşmiyor.', 'request_hash_mismatch');
        }
        validatedRequestHash = actualRequestHash;
        assertProposalApproval(workingProposal, {
          scopeKey: workingProposal.requestScopeKey ?? workingProposal.scopeKey,
          requestHash: actualRequestHash,
          now: this.now(),
        });
        if (store) {
          if (workingProposal.status === 'approved') workingProposal = await this.changeProposal(workingProposal.id, 'begin', null, workingProposal, { now: this.now() });
          else if (workingProposal.status !== 'applying') {
            throw makeError('Proposal uygulanabilir durumda değil.', 'approval_required');
          }
        } else if (workingProposal.status === 'approved') {
          workingProposal = beginProposal(workingProposal, { now: this.now() });
        } else if (workingProposal.status !== 'applying') {
          throw makeError('Proposal uygulanabilir durumda değil.', 'approval_required');
        }
        proposalBegun = true;
        context.proposal = workingProposal;
      }
      this.checkScope(scopeKey);

      // Native kullanıcı intent'i gibi önceden snapshot alınan akışlarda aynı
      // transaction manager kullanılır; normal yol her zaman capture yapar.
      snapshot = preSnapshot ? this.snapshotClone(preSnapshot) : await this.captureScope(scopeKey, { snapshotType });
      if (!snapshot || (snapshot.scopeKey && snapshot.scopeKey !== scopeKey)) {
        throw makeError('Snapshot kapsamı transaction kapsamıyla eşleşmiyor.', 'scope_mismatch');
      }
      context.snapshot = snapshot;
      const before = snapshot?.drawings ?? [];
      context.beforeIds = new Set(before.map((drawing) => String(typeof drawing === 'string' ? drawing : drawing?.id ?? '')).filter(Boolean));

      const report = await apply(context);
      this.checkScope(scopeKey);
      if (controller.signal.aborted || signal?.aborted) throw abortError();
      // TTL yalnız approve anında değil, mutasyon başladıktan sonra commit
      // öncesinde de denetlenir. Uzun süren bir handler süresi dolmuş bir
      // onayı sessizce kullanamaz.
      if (proposalBegun) {
        assertProposalApproval(workingProposal, {
          scopeKey: workingProposal.requestScopeKey ?? workingProposal.scopeKey,
          requestHash: validatedRequestHash,
          now: this.now(),
        });
      }
      if (report?.aborted) throw abortError();
      if (report?.ok === false) {
        throw makeError(report?.error || 'Çizim uygulanamadı.', report?.reason || 'transaction_failed', { report });
      }
      const verified = await this.verify(context, report);
      if (controller.signal.aborted || signal?.aborted) throw abortError();
      if (verified?.ok === false) {
        throw makeError(verified?.error || 'Çizim doğrulanamadı.', verified?.reason || 'verification_failed', { report: verified });
      }
      if (proposalBegun) {
        assertProposalApproval(workingProposal, {
          scopeKey: workingProposal.requestScopeKey ?? workingProposal.scopeKey,
          requestHash: validatedRequestHash,
          now: this.now(),
        });
      }
      const after = await this.captureScope(scopeKey, { snapshotType });
      context.createdIds = snapshotType === 'app'
        ? new Set(Array.from(verified?.createdIds ?? report?.createdIds ?? [], (id) => String(typeof id === 'string' ? id : id?.id ?? id)).filter(Boolean))
        : new Set(newDrawingIds(before, after?.drawings ?? []));
      context.after = after;

      this.checkScope(scopeKey);
      if (controller.signal.aborted || signal?.aborted) throw abortError();
      if (proposalBegun) {
        assertProposalApproval(workingProposal, {
          scopeKey: workingProposal.requestScopeKey ?? workingProposal.scopeKey,
          requestHash: validatedRequestHash,
          now: this.now(),
        });
      }
      // Commit persistence yalnız burada; event-driven keep() gate kapalıyken çalışmaz.
      await this.persist(scopeKey, { snapshot, context, report: verified ?? report }, context);
      if (proposalBegun) {
        // Persistence gecikebilir; commit persistence sonrasında da onay canlı
        // olmalı. Aksi halde mutasyon geri alınır ve proposal rolled_back olur.
        assertProposalApproval(workingProposal, {
          scopeKey: workingProposal.requestScopeKey ?? workingProposal.scopeKey,
          requestHash: validatedRequestHash,
          now: this.now(),
        });
        const store = this.storeFor(workingProposal);
        if (store) {
          workingProposal = await this.changeProposal(workingProposal.id, 'complete', { transactionId, report: verified ?? report }, workingProposal, { now: this.now() });
        } else {
          workingProposal = completeProposal(workingProposal, { transactionId, report: verified ?? report }, { now: this.now() });
        }
      }
      return {
        status: 'applied',
        transactionId,
        scopeKey,
        report: verified ?? report,
        proposal: workingProposal,
        createdIds: [...context.createdIds],
        partial: Boolean((verified ?? report)?.partial
          || (verified ?? report)?.results?.some((item) => item?.partial)
          || ((verified ?? report)?.verified === false && Number((verified ?? report)?.rendered) > 0)),
      };
    } catch (error) {
      const failure = error?.name === 'AbortError' ? abortError(error.message) : error;
      let restoreError = null;
      let proposalError = null;
      const observedScope = this.getScope?.() ?? null;
      context.returnScopeKey = returnScopeKey || (observedScope && observedScope !== scopeKey ? observedScope : null);
      context.scopeChanged = Boolean(context.returnScopeKey || (observedScope && observedScope !== scopeKey));
      context.allowScopeRestore = true;
      if (snapshot) {
        try {
          // Handler yanlışlıkla üçüncü bir kapsama geçse bile önce hedef
          // snapshot'ın grafiğini aktive et. Böylece restore yanlış grafiğe
          // yazılmaz; yalnız ondan sonra orijinal kapsama dönülür.
          if (activateScope && observedScope !== scopeKey) await activateScope(scopeKey);
          await this.restore(scopeKey, snapshot, context);
          await this.persist(scopeKey, { snapshot, context, rolledBack: true }, context);
          if (returnScopeKey && activateScope) {
            // Proposal terminal duruma geçmeden önce kapsam dönüşünü de
            // tamamla; dönüş hatası restoreError olarak proposal'ı applying tutar.
            await activateScope(returnScopeKey);
          }
        } catch (restoreFailure) {
          restoreError = restoreFailure;
          failure.rollbackSkipped = 'restore_failed';
        }
      } else if (returnScopeKey && activateScope && observedScope !== returnScopeKey) {
        // Snapshot alınamadan onay doğrulaması başarısız olabilir; bu durumda
        // mutasyon yoktur ama geçici hedef geçişi de geri alınmalıdır.
        try { await activateScope(returnScopeKey); }
        catch (restoreFailure) {
          restoreError = restoreFailure;
          failure.rollbackSkipped = 'restore_failed';
        }
      }
      // Restore/persist rollback'u başarısızsa proposal'ı rolled_back diye
      // işaretlemeyin; kalıcı state'in gerçekten geri alındığı kanıtlanmadı.
      // Applying durumunda tutmak, UI'ın yanlış "geri alındı" bildirimini önler.
      if (proposalBegun && !restoreError) {
        try {
          const store = this.storeFor(workingProposal);
          if (store) workingProposal = await this.changeProposal(workingProposal.id, 'rollback', { transactionId, error: failure.message }, workingProposal, { now: this.now() });
          else workingProposal = rollbackProposal(workingProposal, { transactionId, error: failure.message }, { now: this.now() });
        } catch (proposalFailure) {
          proposalError = proposalFailure;
        }
      }
      failure.rollbackError = restoreError || proposalError || null;
      failure.restoreError = restoreError;
      failure.proposalRollbackError = proposalError;
      failure.transactionId = transactionId;
      failure.scopeKey = scopeKey;
      failure.proposal = workingProposal;
      throw failure;
    } finally {
      signal?.removeEventListener?.('abort', onAbort);
      for (const key of involvedScopes) {
        if (this.active.get(key)?.transactionId === transactionId) this.active.delete(key);
      }
      if (persistenceSuspended) this.resumePersistence({ transactionId, scopeKey });
    }
  }

  cancel(scopeKey, reason = 'Transaction iptal edildi.') {
    const current = this.active.get(scopeKey);
    if (!current) return false;
    current.controller.abort(reason);
    return true;
  }

  cancelAll(reason = 'Transaction iptal edildi.') {
    for (const scopeKey of [...this.active.keys()]) this.cancel(scopeKey, reason);
  }
}

export function createDrawingTransactionManager(options) {
  return new DrawingTransactionManager(options);
}
