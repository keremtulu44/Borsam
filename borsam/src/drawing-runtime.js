// Vela adapter'ını transaction manager'a bağlayan uygulama tarafı runtime.
// Bu dosya Vela'nın kalıcı store/history API'lerini snapshot sınırının dışında
// bırakmaz; DOM veya localStorage'a doğrudan yazmaz.
import {
  assertDrawingMutationAllowed,
  newDrawingIds,
  normalizeDrawingSpec,
  toVelaPayload,
} from './drawing-model.js';
import { stableStringify } from '../../shared/approval-contract.js';

const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
const idOf = (drawing) => String(typeof drawing === 'string' ? drawing : drawing?.id ?? '');
const asArray = (value) => Array.isArray(value) ? value : value == null ? [] : [value];
const DRAWING_EVENTS = [
  'drawing:created', 'drawing:edited', 'drawing:removed',
  'drawing:history', 'drawing:replaced', 'drawing:groups',
];
const sameDrawings = (left, right) => stableStringify(left?.drawings ?? []) === stableStringify(right?.drawings ?? []);
const sameGroups = (left, right) => stableStringify(left?.groups ?? []) === stableStringify(right?.groups ?? []);

// Stil transaction'ında Vela'nın yalnızca ID/count değiştirdiği değil,
// istenen drawing alanlarının da gerçekten yazıldığı doğrulanır. App-side
// meta burada bilinçli olarak karşılaştırılmaz; ownership ayrı index'tedir.
const verificationDrawing = (drawing) => {
  try {
    const value = normalizeDrawingSpec(drawing);
    return {
      id: idOf(value), type: value.type, paneId: value.paneId ?? null,
      anchors: value.anchors, style: value.style,
      ...(value.text !== undefined ? { text: value.text } : {}),
      props: value.props ?? null, locked: Boolean(value.locked), visible: value.visible !== false,
      zIndex: Number(value.zIndex), showOn: value.showOn ?? null, createdAt: value.createdAt ?? null,
    };
  } catch {
    return null;
  }
};

function documentOf(chart) {
  const drawings = chart?.drawings;
  if (!drawings) throw Object.assign(new Error('Grafik çizim store’u hazır değil.'), { code: 'chart_not_ready' });
  const all = clone(drawings.all?.() ?? []);
  const document = typeof drawings.toJSON === 'function'
    ? clone(drawings.toJSON())
    : { version: 1, drawings: all };
  return { all, document };
}

function metadataFor(drawing, metadata) {
  return metadata?.[idOf(drawing)] ?? drawing?.meta ?? null;
}

function drawingWithMetadata(drawing, metadata) {
  const meta = metadataFor(drawing, metadata);
  return normalizeDrawingSpec({ ...clone(drawing), ...(meta ? { meta: clone(meta) } : {}) });
}

function idsForOperation(operation, { drawings, owned }) {
  const method = operation?.method;
  const params = operation?.params ?? operation ?? {};
  const type = String(operation?.type ?? '').toLowerCase();
  if (method === 'delete_drawings' && params.all === true) return drawings.map(idOf).filter(Boolean);
  if (method === 'delete_drawings' || (method === 'clear_drawings' && Array.isArray(params.ids) && params.ids.length)) {
    return asArray(params.ids).map(idOf).filter(Boolean);
  }
  if (method === 'clear_drawings' || type === 'clear') return drawings.map(idOf).filter(Boolean);
  if (method === 'delete_drawings' && !asArray(params.ids).length) return [...(owned?.ozel ?? [])];
  if (method === 'undo_drawing') return drawings.map(idOf).filter(Boolean);
  if (method === 'draw_layer' || type === 'draw') {
    const replace = params.replace === true || params.append === false;
    return replace ? [...(owned?.[String(params.layer ?? params.tool ?? operation.tool ?? '').toLowerCase()] ?? [])] : [];
  }
  if (method === 'draw_custom_sketch' || type === 'sketch') {
    const replace = params.replace === true || params.append === false;
    return replace ? [...(owned?.ozel ?? [])] : [];
  }
  if (type === 'erase') return [...(owned?.[String(params.tool ?? operation.tool ?? '').toLowerCase()] ?? [])];
  // Stil/visibility/lock/z-order/group gibi app-side object operations de
  // aynı sahiplik kapısından geçmelidir. Bunları boş target listesine
  // çevirmek AI/MCP için fail-open olurdu.
  const directIds = [...new Set([
    ...asArray(params?.ids), ...asArray(params?.id), ...asArray(params?.drawingId),
    ...asArray(operation?.ids), ...asArray(operation?.id), ...asArray(operation?.drawingId),
  ].map(idOf).filter(Boolean))];
  return directIds;
}

/**
 * AI/MCP'nin dokunabileceği nesneleri fail-closed denetler. Legacy/owner metadata'sı
 * olmayan nesne kullanıcı nesnesi sayılır.
 */
export function assertDrawingOperationAllowed(operation, {
  drawings = [], owned = {}, metadata = {}, source = 'manual', proposalId = null,
} = {}) {
  if (source === 'manual') return true;
  const byId = new Map(drawings.map((drawing) => [idOf(drawing), drawing]));
  const ids = idsForOperation(operation, { drawings, owned });
  const type = String(operation?.type ?? operation?.kind ?? '').toLowerCase();
  const existingTargetTypes = new Set(['style', 'visibility', 'lock', 'zorder', 'reorder', 'group', 'ungroup', 'delete']);
  if (!ids.length && existingTargetTypes.has(type)) {
    throw Object.assign(new Error('AI/MCP hedef nesne kimliği vermeden object mutation yapamaz.'), { code: 'forbidden_source' });
  }
  for (const id of ids) {
    const drawing = byId.get(id);
    // owned listesindeki ama store'da olmayan kayıt, rollback/invalid ID demektir;
    // AI/MCP bunu sessizce temizleyemez.
    if (!drawing) throw Object.assign(new Error('AI/MCP bilinmeyen veya eski bir çizim kimliğine dokunamaz.'), { code: 'forbidden_source' });
    assertDrawingMutationAllowed(drawingWithMetadata(drawing, metadata), { source, proposalId });
  }
  return true;
}

/** Yeni IDs için app-side ownership index'ini günceller; Vela payload'ına meta sızmaz. */
export function tagNewDrawingMetadata({ drawings, beforeIds, metadata = {}, ...meta }) {
  const next = clone(metadata);
  const previous = beforeIds instanceof Set ? [...beforeIds] : beforeIds;
  for (const id of newDrawingIds(previous, drawings)) {
    next[id] = {
      ...(next[id] ?? {}),
      ...clone(meta),
      owner: meta.owner ?? 'ai',
      source: meta.source ?? 'chat',
    };
  }
  return next;
}

/**
 * Snapshot/restore/persist/verify callback'lerini Vela'ya uyarlar.
 * `activateScope` yalnızca rollback sırasında kapsamı geri almak için kullanılır;
 * normal çizim/preview sırasında kapsam değiştirmez.
 */
export class VelaDrawingAdapter {
  constructor({
    getChart,
    getAuto,
    getScopeKey,
    getMetadata = () => ({}),
    setMetadata = () => {},
    activateScope = async () => {},
    onPersist = () => {},
  } = {}) {
    this.getChart = getChart;
    this.getAuto = getAuto;
    this.getScopeKey = getScopeKey;
    this.getMetadata = getMetadata;
    this.setMetadata = setMetadata;
    this.activateScope = activateScope;
    this.onPersist = onPersist;
    this.trackedChart = null;
    this.eventLog = null;
    this.eventUnsubscribers = [];
  }

  /** Transaction süresince history güvenli rollback için olay defteri tutar. */
  finishTracking() {
    for (const unsubscribe of this.eventUnsubscribers) {
      try { unsubscribe(); } catch { /* Event bus zaten kapanmış olabilir. */ }
    }
    this.eventUnsubscribers = [];
    this.trackedChart = null;
    this.eventLog = null;
  }

  trackChart(chart) {
    if (!chart || this.trackedChart === chart) return;
    this.finishTracking();
    this.trackedChart = chart;
    this.eventLog = [];
    if (typeof chart.on !== 'function') return;
    for (const event of DRAWING_EVENTS) {
      try {
        const unsubscribe = chart.on(event, (payload) => {
          this.eventLog?.push({ event, payload: clone(payload ?? null) });
        });
        if (typeof unsubscribe === 'function') this.eventUnsubscribers.push(unsubscribe);
      } catch { /* Bazı Vela renderer'ları olay aboneliğini desteklemez. */ }
    }
  }

  capture(scopeKey) {
    const chart = this.getChart?.();
    const currentScope = this.getScopeKey?.();
    if (!chart || currentScope !== scopeKey) {
      throw Object.assign(new Error('Snapshot alınan kapsam aktif grafik kapsamıyla eşleşmiyor.'), { code: 'scope_mismatch' });
    }
    this.trackChart(chart);
    const { all, document } = documentOf(chart);
    return {
      scopeKey,
      document,
      drawings: all,
      owned: clone(this.getAuto?.()?.owned ?? {}),
      metadata: clone(this.getMetadata?.() ?? {}),
    };
  }

  /** App-side ownership metadata'sı ile canonical nesne listesi. */
  canonicalDrawings() {
    const chart = this.getChart?.();
    if (!chart?.drawings) return [];
    const metadata = this.getMetadata?.() ?? {};
    let drawings;
    try { drawings = documentOf(chart).all; } catch { return []; }
    return drawings.map((drawing) => {
      const id = idOf(drawing);
      return normalizeDrawingSpec({
        ...drawing,
        meta: { ...(drawing?.meta ?? {}), ...(metadata?.[id] ?? {}) },
      });
    });
  }

  _ghostSupport() {
    const chart = this.getChart?.();
    const store = chart?.drawings;
    const rendererControl = chart?.renderer;
    // VelaWorkspace chart.renderer bir RendererControl facade'idir; gerçek
    // userDrawingsPort, facade'in .renderer nesnesindedir. DrawingController
    // da aynı port'u this.port olarak tutar; capability bu exact seam'den
    // doğrulanmalıdır. setExternalGhost metodunun varlığı tek başına kanıt değildir.
    const renderer = rendererControl?.renderer ?? rendererControl;
    if (!store || store.enabled === false || store.supported === false || typeof store.setExternalGhost !== 'function') {
      return { supported: false, reason: 'ghost_unsupported' };
    }
    const port = store.port ?? renderer?.userDrawingsPort ?? rendererControl?.userDrawingsPort;
    if (typeof port?.setExternalGhost !== 'function') return { supported: false, reason: 'ghost_unsupported' };
    return { supported: true };
  }

  /** Runtime capability probe; method varlığı render kanıtı olarak sunulmaz. */
  capabilities() {
    const chart = this.getChart?.();
    const store = chart?.drawings;
    const renderer = chart?.renderer;
    return {
      update: typeof store?.update === 'function',
      updateMany: typeof store?.updateMany === 'function',
      removeMany: typeof store?.removeMany === 'function',
      groups: typeof store?.groups === 'function' && typeof store?.setGroups === 'function',
      select: typeof store?.select === 'function',
      ghost: this._ghostSupport().supported,
      // Template write/rollback full-map API'si olmadan local yedekle
      // başarı iddia edilmemeli; tek item alias'ları yeterli sayılmaz.
      templates: typeof store?.toolTemplates === 'function' && typeof store?.setToolTemplates === 'function',
      toolDefaults: typeof store?.setToolDefaults === 'function' && typeof store?.toolDefaults === 'function',
      drawingDepth: Boolean(renderer?.capabilities?.drawingDepth),
    };
  }

  groups() {
    const store = this.getChart?.()?.drawings;
    if (typeof store?.groups === 'function') return clone(store.groups() ?? []);
    try { return clone(documentOf(this.getChart?.()).document.groups ?? []); } catch { return []; }
  }

  select(ids = []) {
    const store = this.getChart?.()?.drawings;
    if (typeof store?.select !== 'function') return { supported: false, reason: 'selection_unsupported' };
    const list = asArray(ids).map(idOf).filter(Boolean);
    store.select(list);
    return { supported: true, ids: list };
  }

  /**
   * Stil/object-tree patch'leri Vela'nın tek undo adımına yazar. Anchors, props,
   * kimlik ve app-side ownership metadata'sı patch'ten asla geçirilmez.
   */
  applyPatches(patches = []) {
    const store = this.getChart?.()?.drawings;
    const list = asArray(patches).filter(Boolean);
    if (!store || !list.length) throw Object.assign(new Error('Güncellenecek drawing bulunamadı.'), { code: 'drawing_not_found' });
    if (list.length > 1 && typeof store.updateMany !== 'function' && typeof store.update !== 'function') {
      throw Object.assign(new Error('Toplu drawing güncellemesi bu renderer’da desteklenmiyor.'), { code: 'batch_update_unsupported' });
    }
    if (list.length > 1 && typeof store.updateMany !== 'function') {
      throw Object.assign(new Error('Tek undo adımıyla toplu güncelleme desteklenmiyor.'), { code: 'batch_update_unsupported' });
    }
    const current = this.canonicalDrawings();
    const byId = new Map(current.map((drawing) => [idOf(drawing), drawing]));
    const resolved = list.map((entry) => {
      const id = idOf(entry?.id ?? entry?.drawing?.id);
      const base = byId.get(id);
      if (!base) throw Object.assign(new Error('Güncellenecek çizim bulunamadı.'), { code: 'drawing_not_found' });
      const input = entry?.patch ?? entry?.drawing ?? entry;
      const next = normalizeDrawingSpec({ ...base, ...input, id, meta: base.meta });
      const patch = {};
      if (input?.style !== undefined || next.style !== undefined) patch.style = clone(next.style);
      if (input?.text !== undefined || next.text !== undefined) patch.text = next.text === undefined ? null : clone(next.text);
      for (const key of ['visible', 'locked', 'zIndex', 'showOn']) {
        if (input?.[key] !== undefined || next[key] !== undefined) patch[key] = clone(next[key]);
      }
      return { id, patch };
    });
    if (resolved.length === 1) {
      if (typeof store.update !== 'function') throw Object.assign(new Error('Vela drawing update API’sı gerekli.'), { code: 'style_update_unsupported' });
      store.update(resolved[0].id, resolved[0].patch);
    } else {
      store.updateMany(resolved);
    }
    const after = this.canonicalDrawings();
    return resolved.map(({ id }) => after.find((drawing) => idOf(drawing) === id) ?? null);
  }

  applyStyle(id, drawing) {
    const [updated] = this.applyPatches([{ id, drawing }]);
    if (!updated) throw Object.assign(new Error('Vela drawing update başarısız.'), { code: 'style_update_failed' });
    return updated;
  }

  removeMany(ids = []) {
    const store = this.getChart?.()?.drawings;
    const list = [...new Set(asArray(ids).map(idOf).filter(Boolean))];
    if (!list.length) return [];
    if (typeof store?.removeMany === 'function') store.removeMany(list);
    else if (list.length === 1 && typeof store?.remove === 'function') store.remove(list[0]);
    else if (list.length > 1) throw Object.assign(new Error('Toplu silme tek undo adımı desteklenmiyor.'), { code: 'batch_delete_unsupported' });
    else throw Object.assign(new Error('Drawing silme API’sı desteklenmiyor.'), { code: 'delete_unsupported' });
    return list;
  }

  setGroups(groups = []) {
    const store = this.getChart?.()?.drawings;
    if (typeof store?.setGroups !== 'function') throw Object.assign(new Error('Drawing grupları bu renderer’da desteklenmiyor.'), { code: 'groups_unsupported' });
    store.setGroups(clone(groups));
    return this.groups();
  }

  async restore(scopeKey, snapshot, context = {}) {
    if (!snapshot) return;
    const targetScope = snapshot.scopeKey ?? scopeKey;
    const current = this.getScopeKey?.();
    // fromJSON Vela 0.11.5'te history'yi siler. Kapsam değişmişse history
    // snapshot'ı da değişmiş demektir; kör şekilde hedef grafiğe geçip
    // fromJSON çağırmak yerine açık hata veriyoruz.
    if (current !== targetScope) {
      throw Object.assign(new Error('Kapsam değiştiği için history-safe rollback uygulanamadı; önce manuel olarak hedef kapsamı açın.'), { code: 'rollback_scope_unsafe' });
    }
    const chart = this.getChart?.();
    const drawings = chart?.drawings;
    if (!chart || !drawings) throw Object.assign(new Error('Rollback için grafik store’u gerekli.'), { code: 'chart_not_ready' });
    const events = this.eventLog ?? [];
    const historyUnsafe = events.some((entry) => entry.event === 'drawing:history' || entry.event === 'drawing:replaced');
    if (historyUnsafe) {
      throw Object.assign(new Error('Transaction sırasında Vela history/replace olayı oluştu; otomatik rollback güvenle doğrulanamadı.'), { code: 'rollback_history_unsafe' });
    }
    const targetDocument = clone(snapshot.document ?? { version: 1, drawings: snapshot.drawings ?? [] });
    const currentDocument = documentOf(chart).document;
    const mutationEvents = events.some((entry) => ['drawing:created', 'drawing:edited', 'drawing:removed'].includes(entry.event));
    const drawingsEqual = () => sameDrawings(documentOf(chart).document, targetDocument);

    if (!drawingsEqual()) {
      if (!mutationEvents) {
        throw Object.assign(new Error('Drawing store değişimi olay defterinde görünmüyor; rollback güvenle yapılamaz.'), { code: 'rollback_untracked_mutation' });
      }
      if (typeof drawings.undo !== 'function' || typeof drawings.canUndo !== 'function') {
        throw Object.assign(new Error('Vela undo API’si history-safe rollback için desteklenmiyor.'), { code: 'rollback_unsupported' });
      }
      // Yalnız transaction süresince oluşan add/update/remove olayları undo ile
      // tersine çevrilebilir. fromJSON/replaced ve dış history olayları yukarıda
      // fail-closed durdurulur. Snapshot’a ulaşınca durur; kör undo döngüsü yok.
      let guard = 0;
      while (!drawingsEqual()) {
        if (guard++ > 1000 || !drawings.canUndo()) {
          throw Object.assign(new Error('Vela history snapshot’a geri dönmedi; rollback yarım kalabilir.'), { code: 'rollback_history_exhausted' });
        }
        const undoResult = drawings.undo();
        if (undoResult === false || undoResult?.ok === false) {
          throw Object.assign(new Error(undoResult?.error || 'Vela undo rollback işlemini tamamlayamadı.'), {
            code: 'rollback_undo_failed', nativeCode: undoResult?.code ?? null,
          });
        }
      }
    } else if (mutationEvents) {
      // Net drawing diff'i sıfır olsa bile history değişmiş olabilir. Snapshot'a
      // ulaşıldığı sanılarak history'nin de eski olduğu iddia edilemez.
      throw Object.assign(new Error('Drawing state net aynı olsa da transaction history’si doğrulanamadı.'), { code: 'rollback_history_unconfirmed' });
    }

    const restoredDocument = documentOf(chart).document;
    if (!sameDrawings(restoredDocument, targetDocument)) {
      throw Object.assign(new Error('Rollback drawing JSON’u snapshot ile eşleşmedi.'), { code: 'rollback_verification_failed' });
    }
    if (typeof drawings.setGroups === 'function' && !sameGroups(restoredDocument, targetDocument)) {
      drawings.setGroups(clone(targetDocument.groups ?? []));
    }
    const auto = this.getAuto?.();
    if (auto) {
      auto.owned = clone(snapshot.owned ?? {});
      auto.vectorObjects = [];
      auto._clearVectorCanvas?.();
    }
    this.setMetadata(clone(snapshot.metadata ?? {}));
    this.returnScopeAfterPersist = null;
  }

  async persist(scopeKey, { snapshot, rolledBack = false } = {}) {
    const targetScope = rolledBack ? snapshot?.scopeKey ?? scopeKey : scopeKey;
    if (this.getScopeKey?.() !== targetScope) {
      throw Object.assign(new Error('Persistence kapsamı aktif grafik kapsamıyla eşleşmiyor.'), { code: 'scope_mismatch' });
    }
    const { all, document } = documentOf(this.getChart?.());
    const owned = clone(this.getAuto?.()?.owned ?? {});
    const metadata = clone(this.getMetadata?.() ?? {});
    // Commit sırasında gerçekten silinen IDs'lerin stale ownership kaydı da
    // temizlenir. Rollback snapshot'ı eski IDs'leri geri getirdiği için bunu
    // etkilemez; bilinmeyen/legacy kayıtlar sessizce AI'a devredilmez.
    if (snapshot && !rolledBack) {
      const currentIds = new Set(all.map(idOf).filter(Boolean));
      for (const id of Object.keys(metadata)) {
        if (!currentIds.has(id)) delete metadata[id];
      }
      this.setMetadata(clone(metadata));
    }
    await this.onPersist({ scopeKey: targetScope, document, drawings: all, owned, metadata, rolledBack });
    const returnScope = rolledBack ? this.returnScopeAfterPersist : null;
    this.returnScopeAfterPersist = null;
    this.finishTracking();
    if (returnScope && this.getScopeKey?.() === targetScope) await this.activateScope(returnScope);
  }

  async verify(context, report) {
    const chart = this.getChart?.();
    if (!chart) return { ...report, ok: false, verified: false, error: 'Grafik doğrulanamadı.' };
    const { all } = documentOf(chart);
    const actualIds = new Set(all.map(idOf).filter(Boolean));
    const beforeIds = new Set((context.snapshot?.drawings ?? []).map(idOf).filter(Boolean));
    const created = new Set(asArray(report?.createdIds).map(idOf).filter(Boolean));
    const deleted = new Set(asArray(report?.deletedIds).map(idOf).filter(Boolean));
    if (report?.expectedGroups !== undefined
      && stableStringify(documentOf(chart).document.groups ?? []) !== stableStringify(report.expectedGroups ?? [])) {
      return {
        ...report,
        ok: false,
        verified: false,
        error: 'Drawing grupları Vela store’a yazılmadı; transaction geri alınacak.',
      };
    }
    const expectedDrawings = asArray(report?.expectedDrawings);
    if (expectedDrawings.length) {
      const mismatches = [];
      for (const entry of expectedDrawings) {
        const id = idOf(entry?.id ?? entry?.drawing);
        const expected = verificationDrawing(entry?.drawing ?? entry);
        const actual = all.find((drawing) => idOf(drawing) === id);
        const actualView = actual ? verificationDrawing(actual) : null;
        if (!expected || !actualView || stableStringify(expected) !== stableStringify(actualView)) mismatches.push(id);
      }
      if (mismatches.length) {
        return {
          ...report,
          ok: false,
          verified: false,
          error: 'İstenen stil/nesne alanları Vela store’a yazılmadı; transaction geri alınacak.',
          styleMismatch: mismatches.slice(0, 8),
        };
      }
    }
    // Eski adapter çağrılarında diff fallback'i kullanılır; runtime açık ID
    // listesi verdiğinde beklenmeyen eşzamanlı mutation da yakalanır.
    if (!created.size) for (const id of actualIds) if (!beforeIds.has(id)) created.add(id);
    if (!deleted.size) for (const id of beforeIds) if (!actualIds.has(id)) deleted.add(id);
    const expectedIds = new Set(beforeIds);
    for (const id of deleted) expectedIds.delete(id);
    for (const id of created) expectedIds.add(id);
    const missing = [...expectedIds].filter((id) => !actualIds.has(id));
    const unexpected = [...actualIds].filter((id) => !expectedIds.has(id));
    const stillDeleted = [...deleted].filter((id) => actualIds.has(id));
    const partial = Boolean(report?.partial || report?.results?.some((item) => item?.partial
      || (item?.verified === false && Number(item?.rendered ?? 0) > 0)));
    const countMismatch = Number.isFinite(Number(report?.expectedRemaining))
      && all.length !== Number(report.expectedRemaining);
    if (missing.length || unexpected.length || stillDeleted.length || countMismatch) {
      return {
        ...report,
        ok: false,
        verified: false,
        partial,
        error: 'Çizim store doğrulaması başarısız; transaction geri alınacak.',
        missing: missing.slice(0, 8),
        unexpected: unexpected.slice(0, 8),
        stillDeleted: stillDeleted.slice(0, 8),
        expectedRemaining: report?.expectedRemaining,
        actualRemaining: all.length,
      };
    }
    return { ...report, ok: report?.ok !== false, verified: !partial, partial };
  }

  assertAllowed(operation, { source = 'manual', proposalId = null } = {}) {
    const chart = this.getChart?.();
    const { all } = documentOf(chart);
    return assertDrawingOperationAllowed(operation, {
      drawings: all,
      owned: this.getAuto?.()?.owned ?? {},
      metadata: this.getMetadata?.() ?? {},
      source,
      proposalId,
    });
  }

  tagNew({ drawings, beforeIds }, meta) {
    this.setMetadata(tagNewDrawingMetadata({
      drawings,
      beforeIds,
      metadata: this.getMetadata?.() ?? {},
      ...meta,
    }));
  }

  /** Vela ghost seam'i; kalıcı add/update/remove/fromJSON/keep çağrısı içermez. */
  preview(specs, { scopeKey } = {}) {
    const chart = this.getChart?.();
    if (!chart || this.getScopeKey?.() !== scopeKey) return { supported: false, reason: 'scope_mismatch' };
    const drawings = chart.drawings;
    const ghostSupport = this._ghostSupport();
    if (!ghostSupport.supported) return ghostSupport;
    const list = asArray(specs).filter(Boolean);
    if (!list.length) {
      drawings.setExternalGhost(null);
      return { supported: true, count: 0 };
    }
    // 0.11.5 ghost tek dokümandır. Birden çok spec için yalnızca ilkini ghost olarak
    // gösterir; kalanlar kalıcı nesne olarak uydurulmaz.
    const spec = list[0];
    const canonical = normalizeDrawingSpec(spec, { owner: 'preview', source: 'preview' });
    const doc = {
      ...toVelaPayload({ ...canonical, visible: true, locked: false }),
      id: String(spec.id ?? `preview_${Date.now().toString(36)}`),
      paneId: spec.paneId ?? 'price',
      createdAt: Number(spec.createdAt) || Date.now(),
    };
    drawings.setExternalGhost(doc);
    return { supported: true, count: list.length, shown: 1, partial: list.length > 1, truncated: list.length > 1 };
  }

  clearPreview() {
    const drawings = this.getChart?.()?.drawings;
    drawings?.setExternalGhost?.(null);
    drawings?.setExternalDrag?.(null);
  }
}

export function createVelaDrawingAdapter(options) {
  return new VelaDrawingAdapter(options);
}
