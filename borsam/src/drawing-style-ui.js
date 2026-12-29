// DOM/bottom-sheet controller'ı; saf style resolver ve transaction ile birlikte çalışır.
import { el } from './ui-helpers.js';
import {
  applyStylePatch, objectTreeRows, presetStyle, STYLE_PRESETS,
} from './drawing-style.js';
import {
  groupHidden, groupMembers, renameGroup as renameGroupList, removeGroups, summarizeEdits,
} from './drawing-edit.js';
import { DrawingPreview } from './drawing-preview.js';
import { patchDrawingSpec } from './drawing-model.js';
import { DRAWING_TEMPLATE_NAME_MAX, normalizeDrawingTemplates, templateSettings } from './drawing-template-store.js';

export { DRAWING_TEMPLATE_NAME_MAX, normalizeDrawingTemplates, templateSettings } from './drawing-template-store.js';

const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
const asArray = (value) => Array.isArray(value) ? value : value == null ? [] : [value];
const idOf = (value) => String(typeof value === 'string' ? value : value?.id ?? '');
const makeError = (message, code) => Object.assign(new Error(message), { code });
const drawingFingerprint = (drawing) => JSON.stringify({
  id: idOf(drawing), type: drawing?.type ?? drawing?.kind ?? null,
  paneId: drawing?.paneId ?? null, anchors: drawing?.anchors ?? [],
  style: drawing?.style ?? {}, text: drawing?.text ?? null, props: drawing?.props ?? null,
  locked: Boolean(drawing?.locked), visible: drawing?.visible !== false,
  zIndex: Number(drawing?.zIndex ?? 0), showOn: drawing?.showOn ?? null,
  createdAt: drawing?.createdAt ?? null, meta: drawing?.meta ?? null,
});

/** Seçili IDs'yi mevcut gruplardan çıkarıp yeni tek gruba bağlar. */
export function groupedDocument(groups = [], ids = [], name = '', idFactory = () => `group_${Date.now().toString(36)}`) {
  const selected = new Set(asArray(ids).map(idOf).filter(Boolean));
  const cleanName = String(name ?? '').trim().slice(0, 80);
  if (!selected.size || !cleanName) throw makeError('Grup için nesne ve isim gerekli.', 'group_required');
  const rest = asArray(groups).map((group) => ({
    ...clone(group),
    ids: asArray(group?.ids).map(idOf).filter((id) => id && !selected.has(id)),
  })).filter((group) => group.id);
  return [...rest, { id: String(idFactory()), name: cleanName, ids: [...selected] }];
}

export function ungroupedDocument(groups = [], ids = []) {
  const selected = new Set(asArray(ids).map(idOf).filter(Boolean));
  return asArray(groups).map((group) => ({
    ...clone(group),
    ids: asArray(group?.ids).map(idOf).filter((id) => id && !selected.has(id)),
  })).filter((group) => group.id);
}

/**
 * Seçim + draft + transaction state'i DOM'dan bağımsız tutulur. Slider/input
 * değişiklikleri burada kalıcı Vela yazımı yapmaz; yalnız draft ve ghost üretir.
 */
export class DrawingStyleController {
  constructor({
    getDrawings = () => [], getGroups = () => [], transaction = null,
    applyPatch = null, applyPatches = null, removeDrawings = null, setGroups = null,
    selectDrawing = null, preview = null, capabilities = {}, onChange = null,
    getScopeKey = null, getTemplates = () => [], saveTemplate = null,
    deleteTemplate = null, getTheme = () => 'dark', onTheme = null,
    duplicate = null,
    source = 'manual', proposal = null, assertAllowed = null,
    idFactory = () => `group_${Date.now().toString(36)}`,
  } = {}) {
    this.getDrawings = getDrawings;
    this.getGroups = getGroups;
    this.transaction = transaction;
    this.applyPatch = applyPatch;
    this.applyPatches = applyPatches;
    this.removeDrawings = removeDrawings;
    this.setGroups = setGroups;
    this.selectDrawing = selectDrawing;
    this.preview = preview ?? new DrawingPreview();
    this.capabilities = capabilities;
    this.onChange = onChange;
    this.getScopeKey = getScopeKey;
    this.getTemplates = getTemplates;
    this.saveTemplateCallback = saveTemplate;
    this.deleteTemplateCallback = deleteTemplate;
    this.getTheme = getTheme;
    this.onTheme = onTheme;
    this.duplicate = duplicate;
    this.source = source;
    this.proposal = proposal;
    this.assertAllowed = assertAllowed;
    this.idFactory = idFactory;
    this.selectedIds = [];
    this.selectedId = null;
    this.scopeKey = null;
    this.originals = new Map();
    this.drafts = new Map();
    this.draft = null;
    this.original = null;
    this.unsupported = [];
    this.errors = [];
    this.warnings = [];
  }

  get dirty() {
    if (this.unsupported.length || this.errors.length) return true;
    return this.selectedIds.some((id) => JSON.stringify(this.drafts.get(id) ?? null) !== JSON.stringify(this.originals.get(id) ?? null));
  }

  rows() {
    return objectTreeRows(this.getDrawings(), this.getGroups?.() ?? [])
      .map((row) => ({
        ...row,
        selected: this.selectedIds.includes(row.id),
        // Grup başlığı göz düğmesi: grubun tamamı gizliyse "göster" sunulur.
        groupHidden: row.groupId ? groupHidden(row.groupId, this.getGroups?.() ?? [], this.getDrawings()) : false,
      }));
  }

  /** Panelin "Uygula (n)" sayacı: kaç nesnede, hangi alanlar değişti. */
  changeSummary() {
    const pairs = this.selectedIds.map((id) => ({
      before: this.originals.get(id), after: this.drafts.get(id),
    }));
    return summarizeEdits(pairs);
  }

  _drawing(id) {
    return this.getDrawings().find((drawing) => idOf(drawing) === String(id));
  }

  _assertSelectionChange(next) {
    if (!this.dirty) return;
    const current = new Set(this.selectedIds);
    const target = new Set(next);
    const same = current.size === target.size && [...current].every((id) => target.has(id));
    if (!same) throw makeError('Önce draft’i Uygula veya Vazgeç; seçim değiştirilemez.', 'draft_pending');
  }

  _syncPrimary() {
    this.selectedId = this.selectedIds.includes(this.selectedId) ? this.selectedId : this.selectedIds[0] ?? null;
    this.draft = this.selectedId ? clone(this.drafts.get(this.selectedId) ?? null) : null;
    this.original = this.selectedId ? clone(this.originals.get(this.selectedId) ?? null) : null;
  }

  _resetDrafts() {
    this.originals = new Map();
    this.drafts = new Map();
    for (const id of this.selectedIds) {
      const drawing = this._drawing(id);
      if (!drawing) continue;
      this.originals.set(id, clone(drawing));
      this.drafts.set(id, clone(drawing));
    }
    this._syncPrimary();
  }

  _emit() {
    this._syncPrimary();
    try { this.onChange?.(this.rows(), clone(this.draft), [...this.unsupported], clone(this.errors), [...this.warnings]); } catch { /* UI hatası state'i bozmaz */ }
  }

  _selectOnChart() {
    try { this.selectDrawing?.(this.selectedIds); } catch { /* Renderer selection optional; model seçimi yine çalışır. */ }
  }

  select(id, { additive = false } = {}) {
    const drawing = this._drawing(id);
    if (!drawing) return null;
    const key = idOf(drawing);
    let next;
    if (additive) next = this.selectedIds.includes(key)
      ? this.selectedIds.filter((item) => item !== key)
      : [...this.selectedIds, key];
    else next = [key];
    this._assertSelectionChange(next);
    const sameSelection = next.length === this.selectedIds.length && next.every((id) => this.selectedIds.includes(id));
    if (this.dirty && sameSelection) {
      this._selectOnChart();
      return clone(this.draft);
    }
    if (!next.length) return this.clearSelection();
    this.preview.cancel('Nesne seçimi değiştirildi.');
    this.selectedIds = next;
    this.selectedId = next.includes(key) ? key : next[0];
    this.scopeKey = this.getScopeKey?.() ?? drawing.meta?.scopeKey ?? drawing.scopeKey ?? null;
    this.unsupported = [];
    this.errors = [];
    this.warnings = [];
    this._resetDrafts();
    this._selectOnChart();
    this._emit();
    return clone(this.draft);
  }

  selectMany(ids = []) {
    const valid = [...new Set(asArray(ids).map(idOf).filter((id) => this._drawing(id)))];
    this._assertSelectionChange(valid);
    const sameSelection = valid.length === this.selectedIds.length && valid.every((id) => this.selectedIds.includes(id));
    if (this.dirty && sameSelection) return this.selectedIds.map((id) => clone(this.drafts.get(id)));
    if (!valid.length) return this.clearSelection();
    this.preview.cancel('Nesne seçimi değiştirildi.');
    this.selectedIds = valid;
    this.selectedId = valid[0];
    this.scopeKey = this.getScopeKey?.() ?? this._drawing(valid[0])?.meta?.scopeKey ?? null;
    this.unsupported = [];
    this.errors = [];
    this.warnings = [];
    this._resetDrafts();
    this._selectOnChart();
    this._emit();
    return this.selectedIds.map((id) => clone(this.drafts.get(id)));
  }

  clearSelection() {
    if (this.dirty) throw makeError('Önce draft’i Uygula veya Vazgeç; seçim temizlenemez.', 'draft_pending');
    this.preview.cancel('Seçim temizlendi.');
    this.selectedIds = [];
    this.selectedId = null;
    this.originals.clear();
    this.drafts.clear();
    this._syncPrimary();
    this._selectOnChart();
    this._emit();
    return null;
  }

  _assertDraftAllowed(patch) {
    if (this.source !== 'manual') {
      if (!this.proposal || typeof this.assertAllowed !== 'function') throw makeError('AI/MCP stil değişikliği için onay gerekir.', 'approval_required');
      for (const id of this.selectedIds) this.assertAllowed({ type: 'style', id, params: patch }, { source: this.source, proposalId: this.proposal.id });
    }
    for (const id of this.selectedIds) {
      const original = this.originals.get(id) ?? this._drawing(id);
      // Kilitli nesne yalnız açık unlock patch'i ile aynı draft içinde açılabilir.
      if (original?.locked && patch?.locked !== false) throw makeError('Kilitli nesneyi değiştirmek için önce kilidi açın.', 'drawing_locked');
    }
  }

  patch(patch = {}) {
    if (!this.selectedIds.length || !this.draft) throw makeError('Önce bir nesne seç.', 'selection_required');
    this._assertDraftAllowed(patch);
    // Draft değiştiğinde eski ghost artık geçerli değildir; kalıcı store'a
    // dokunmadan önceki önizlemeyi hemen temizle.
    this.preview.cancel('Stil draft’i değiştirildi.');
    const unsupported = new Set();
    const errors = [];
    const warnings = new Set();
    for (const id of this.selectedIds) {
      const current = this.drafts.get(id) ?? this._drawing(id);
      if (!current) throw makeError('Seçili nesne artık grafikte değil.', 'drawing_not_found');
      const result = applyStylePatch(current, patch, this.capabilities);
      for (const item of result.unsupported ?? []) unsupported.add(item);
      for (const item of result.errors ?? []) errors.push(item);
      for (const item of result.warnings ?? []) warnings.add(item);
      this.drafts.set(id, result.drawing);
    }
    this.unsupported = [...unsupported];
    this.errors = errors;
    this.warnings = [...warnings];
    this._emit();
    return {
      drawing: clone(this.draft),
      drawings: this.selectedIds.map((id) => clone(this.drafts.get(id))),
      unsupported: [...this.unsupported],
      errors: clone(this.errors),
      warnings: [...this.warnings],
    };
  }

  preset(name) {
    return this.patch({ style: presetStyle(name) });
  }

  async showPreview() {
    if (!this.selectedIds.length || !this.draft) return null;
    const scopeKey = this.getScopeKey?.() ?? this.scopeKey;
    if (!scopeKey) throw makeError('Preview scope gerekli.', 'scope_required');
    this.scopeKey = scopeKey;
    return this.preview.show(this.selectedIds.map((id) => this.drafts.get(id)).filter(Boolean), {
      scopeKey,
      proposalId: this.proposal?.id ?? this.draft.meta?.proposalId ?? null,
      metadata: { mode: 'style', drawingIds: [...this.selectedIds] },
    });
  }

  _scope() {
    const scopeKey = this.getScopeKey?.() ?? this.scopeKey;
    if (!scopeKey) throw makeError('Transaction scope gerekli.', 'scope_required');
    if (this.scopeKey && scopeKey !== this.scopeKey) throw makeError('Grafik kapsamı değişti; draft geçersiz.', 'scope_mismatch');
    this.scopeKey = scopeKey;
    return scopeKey;
  }

  _fingerprints() {
    return new Map(this.getDrawings().map((drawing) => [idOf(drawing), drawingFingerprint(drawing)]));
  }

  _targetIds(operations) {
    const ids = new Set();
    for (const operation of asArray(operations)) {
      if (operation?.id != null) ids.add(idOf(operation.id));
      for (const id of asArray(operation?.ids)) if (id != null) ids.add(idOf(id));
    }
    return [...ids].filter(Boolean);
  }

  _assertFingerprints(before, ids) {
    for (const id of ids) {
      const current = this._drawing(id);
      if (!before.has(id) || !current || drawingFingerprint(current) !== before.get(id)) {
        throw makeError('Nesne transaction öncesinde değişti; işlem uygulanamaz.', 'drawing_changed');
      }
    }
  }

  _assertUnchanged() {
    for (const id of this.selectedIds) {
      const before = this.originals.get(id);
      const current = this._drawing(id);
      if (!before || !current || drawingFingerprint(before) !== drawingFingerprint(current)) {
        throw makeError('Nesne draft sırasında değişti; eski draft uygulanamaz.', 'drawing_changed');
      }
    }
  }

  _expectedObjectDrawings(operations) {
    const expected = new Map();
    for (const operation of asArray(operations)) {
      const id = idOf(operation?.id);
      if (!id || !operation?.patch) continue;
      const base = expected.get(id)?.drawing ?? this._drawing(id);
      if (!base) throw makeError('Nesne transaction öncesinde bulunamadı.', 'drawing_not_found');
      expected.set(id, { id, drawing: clone(patchDrawingSpec(base, operation.patch)) });
    }
    return [...expected.values()];
  }

  async apply() {
    if (!this.transaction) throw makeError("Stil transaction'ı hazır değil.", 'transaction_required');
    if (!this.selectedIds.length || !this.draft) throw makeError('Önce bir nesne seç.', 'selection_required');
    if (this.errors.length || this.unsupported.length) {
      const error = makeError('Geçersiz veya desteklenmeyen stil alanı var; değişiklik uygulanmadı.', 'style_validation_failed');
      error.details = { errors: clone(this.errors), unsupported: [...this.unsupported] };
      throw error;
    }
    if (this.selectedIds.length > 1 && typeof this.applyPatches !== 'function') throw makeError('Çoklu stil için toplu update API’sı gerekli.', 'batch_update_unsupported');
    if (this.selectedIds.length === 1 && typeof this.applyPatches !== 'function' && typeof this.applyPatch !== 'function') {
      throw makeError('Stil güncelleme API’sı hazır değil.', 'style_update_unsupported');
    }
    if (!this.dirty) {
      this.preview.cancel('Değişiklik yok.');
      return { status: 'unchanged', drawingIds: [...this.selectedIds], partial: false };
    }
    const scopeKey = this._scope();
    this._assertUnchanged();
    const operations = this.selectedIds.map((id) => ({
      type: 'style', id, scopeKey, patch: clone(this.drafts.get(id)),
    }));
    const before = this._fingerprints();
    const targetIds = this._targetIds(operations);
    const expectedDrawings = operations.map(({ id, patch }) => ({ id, drawing: clone(patch) }));
    const result = await this.transaction.execute({
      scopeKey,
      requestScopeKey: scopeKey,
      allowedScopeKeys: [scopeKey],
      operations,
      source: this.source,
      proposal: this.source === 'manual' ? null : this.proposal,
      apply: async (context) => {
        this._assertFingerprints(before, targetIds);
        const patches = operations.map(({ id, patch }) => ({ id, patch }));
        if (this.applyPatches) await this.applyPatches(patches);
        else for (const { id, patch } of patches) await this.applyPatch?.(id, patch);
        const count = context.snapshot?.drawings?.length ?? this.getDrawings().length;
        return {
          ok: true, results: patches.map(({ id }) => ({ ok: true, drawingId: id })),
          createdIds: [], deletedIds: [], expectedRemaining: count,
          drawingIds: [...this.selectedIds], rendered: patches.length, partial: false,
          expectedDrawings,
        };
      },
    });
    this.preview.cancel('Stil uygulandı.');
    this._resetDrafts();
    this._emit();
    return result;
  }

  cancel() {
    this.preview.cancel('Stil değişikliği iptal edildi.');
    for (const [id, original] of this.originals) this.drafts.set(id, clone(original));
    this.unsupported = [];
    this.errors = [];
    this.warnings = [];
    this._emit();
    return this.selectedIds.map((id) => clone(this.drafts.get(id)));
  }

  reset() { return this.cancel(); }

  _assertObjectAllowed(id, action) {
    const drawing = this._drawing(id);
    if (!drawing) throw makeError('Nesne bulunamadı.', 'drawing_not_found');
    if (this.source !== 'manual') {
      if (!this.proposal || typeof this.assertAllowed !== 'function') throw makeError('AI/MCP nesne işlemi için onay gerekir.', 'approval_required');
      this.assertAllowed({ type: action, id, params: { id } }, { source: this.source, proposalId: this.proposal.id });
    }
    if (drawing.locked && !['unlock', 'lock', 'group', 'ungroup'].includes(action)) {
      throw makeError('Kilitli nesneyi değiştirmek için önce kilidi açın.', 'drawing_locked');
    }
    return drawing;
  }

  _assertPreferenceAllowed(action) {
    if (this.source === 'manual') return;
    // Bu callback'ler direct native/localStorage yazımıdır; proposal hash/TTL
    // ve rollback transaction manager tarafından doğrulanmaz. Fail-closed:
    // tercih mutasyonu için ayrı transaction adapter'ı olmadan AI/MCP yazamaz.
    throw makeError(`AI/MCP ${action} işlemi için transaction adapter gerekir.`, 'preference_transaction_required');
  }

  async _objectTransaction(operations, apply) {
    if (!this.transaction) throw makeError("Nesne transaction'ı hazır değil.", 'transaction_required');
    if (this.dirty) throw makeError('Önce draft’i Uygula veya Vazgeç; nesne işlemi draft üzerine yazılamaz.', 'draft_pending');
    const scopeKey = this._scope();
    const beforeFingerprints = this._fingerprints();
    const targetIds = this._targetIds(operations);
    const expectedDrawings = this._expectedObjectDrawings(operations);
    const result = await this.transaction.execute({
      scopeKey, requestScopeKey: scopeKey, allowedScopeKeys: [scopeKey],
      operations, source: this.source, proposal: this.source === 'manual' ? null : this.proposal,
      apply: async (context) => {
        this._assertFingerprints(beforeFingerprints, targetIds);
        const output = await apply(context) ?? {};
        if (output?.ok === false) throw makeError(output.error || 'Nesne işlemi başarısız.', output.code || 'object_operation_failed');
        const beforeCount = context.snapshot?.drawings?.length ?? this.getDrawings().length;
        const deleted = new Set(asArray(output.deletedIds).map(idOf).filter(Boolean));
        const created = new Set(asArray(output.createdIds).map(idOf).filter(Boolean));
        return {
          ok: true, results: [output], createdIds: [...created], deletedIds: [...deleted],
          expectedRemaining: Math.max(0, beforeCount - deleted.size + created.size),
          ...(Array.isArray(output.groups) ? { expectedGroups: clone(output.groups) } : {}),
          ...(expectedDrawings.length ? { expectedDrawings } : {}),
          partial: false,
        };
      },
    });
    this.preview.cancel('Nesne işlemi uygulandı.');
    this._resetDrafts();
    this._emit();
    return result;
  }

  _patches(ids, patch) {
    const list = asArray(ids).map(idOf).filter(Boolean);
    if (!list.length) throw makeError('İşlem için nesne gerekli.', 'selection_required');
    for (const id of list) this._assertObjectAllowed(id, patch.locked === false ? 'unlock' : 'edit');
    return list.map((id) => ({ id, patch: clone(patch) }));
  }

  async _applyPatches(patches) {
    if (this.applyPatches) return this.applyPatches(patches);
    if (patches.length === 1 && this.applyPatch) return this.applyPatch(patches[0].id, patches[0].patch);
    throw makeError('Nesne güncellemesi için update API’sı gerekli.', 'update_unsupported');
  }

  async toggleVisible(id = this.selectedId) {
    const drawing = this._assertObjectAllowed(id, 'edit');
    const patches = this._patches(id, { visible: drawing.visible === false });
    return this._objectTransaction(patches.map((item) => ({ type: 'visibility', ...item })), () => this._applyPatches(patches));
  }

  async toggleLocked(id = this.selectedId) {
    const current = this._drawing(id);
    if (!current) throw makeError('Nesne bulunamadı.', 'drawing_not_found');
    const drawing = this._assertObjectAllowed(id, current.locked ? 'unlock' : 'lock');
    const patches = this._patches(id, { locked: !drawing.locked });
    return this._objectTransaction(patches.map((item) => ({ type: 'lock', ...item })), () => this._applyPatches(patches));
  }

  async reorder(id = this.selectedId, direction = 'front') {
    if (this.capabilities?.zIndex === false || this.capabilities?.update === false) {
      throw makeError('Z-order güncellemesi bu renderer’da desteklenmiyor.', 'zorder_unsupported');
    }
    const drawing = this._assertObjectAllowed(id, 'reorder');
    const all = this.getDrawings().map((item) => ({ ...item, id: idOf(item) })).filter((item) => item.id);
    const ordered = [...all].sort((a, b) => Number(a.zIndex ?? 0) - Number(b.zIndex ?? 0));
    const index = ordered.findIndex((item) => item.id === idOf(drawing));
    if (index < 0) throw makeError('Nesne bulunamadı.', 'drawing_not_found');
    const currentZ = Number(drawing.zIndex ?? 0);
    const patches = [];
    if (direction === 'front' || direction === 'back') {
      const z = direction === 'front'
        ? Math.max(...all.map((item) => Number(item.zIndex ?? 0)), currentZ) + 1
        : Math.min(...all.map((item) => Number(item.zIndex ?? 0)), currentZ) - 1;
      patches.push({ id: idOf(drawing), patch: { zIndex: z } });
    } else {
      const nextIndex = direction === 'forward' ? index + 1 : index - 1;
      const other = ordered[nextIndex];
      if (!other) return { status: 'unchanged', reason: 'edge' };
      const otherZ = Number(other.zIndex ?? 0);
      if (otherZ === currentZ) {
        patches.push({ id: idOf(drawing), patch: { zIndex: currentZ + (direction === 'forward' ? 0.5 : -0.5) } });
      } else {
        patches.push({ id: idOf(drawing), patch: { zIndex: otherZ } });
        patches.push({ id: other.id, patch: { zIndex: currentZ } });
      }
    }
    for (const item of patches) this._assertObjectAllowed(item.id, 'reorder');
    const result = await this._objectTransaction(patches.map((item) => ({ type: 'zorder', ...item })), () => this._applyPatches(patches));
    if (this.capabilities?.drawingDepth === false) {
      return { ...result, warning: 'Z-order yalnız drawing nesneleri arasında uygulandı; mum/indikatör stack’i etkilenmedi.' };
    }
    return result;
  }

  async deleteSelected(ids = this.selectedIds) {
    const list = [...new Set(asArray(ids).map(idOf).filter(Boolean))];
    if (!list.length) throw makeError('Silinecek nesne seç.', 'selection_required');
    for (const id of list) this._assertObjectAllowed(id, 'delete');
    if (!this.removeDrawings) throw makeError('Drawing silme API’sı hazır değil.', 'delete_unsupported');
    const result = await this._objectTransaction(list.map((id) => ({ type: 'delete', id })), async () => {
      await this.removeDrawings(list);
      return { ok: true, deletedIds: list };
    });
    this.selectedIds = this.selectedIds.filter((id) => !list.includes(id));
    this._resetDrafts();
    this._selectOnChart();
    this._emit();
    return result;
  }

  async groupSelected(name, ids = this.selectedIds) {
    const list = [...new Set(asArray(ids).map(idOf).filter(Boolean))];
    if (!list.length) throw makeError('Gruplanacak nesne seç.', 'selection_required');
    for (const id of list) this._assertObjectAllowed(id, 'group');
    if (!this.setGroups) throw makeError('Drawing grup API’sı hazır değil.', 'groups_unsupported');
    const groups = groupedDocument(this.getGroups?.() ?? [], list, name, this.idFactory);
    const result = await this._objectTransaction([{ type: 'group', ids: list, name }], async () => {
      await this.setGroups(groups);
      return { ok: true, groups };
    });
    return { ...result, warning: 'Grup transaction ile kaydedildi; Vela setGroups native drawing undo history’sine girmez.' };
  }

  async ungroupSelected(ids = this.selectedIds) {
    const list = [...new Set(asArray(ids).map(idOf).filter(Boolean))];
    if (!list.length) throw makeError('Gruptan çıkarılacak nesne seç.', 'selection_required');
    for (const id of list) this._assertObjectAllowed(id, 'ungroup');
    if (!this.setGroups) throw makeError('Drawing grup API’sı hazır değil.', 'groups_unsupported');
    const groups = ungroupedDocument(this.getGroups?.() ?? [], list);
    const result = await this._objectTransaction([{ type: 'ungroup', ids: list }], async () => {
      await this.setGroups(groups);
      return { ok: true, groups };
    });
    return { ...result, warning: 'Grup çıkarma transaction ile kaydedildi; Vela setGroups native drawing undo history’sine girmez.' };
  }

  /** Bir veya çok nesneyi tek işlemde görünür/gizli yapar. */
  async setVisibleMany(ids = [], visible = true) {
    const list = [...new Set(asArray(ids).map(idOf).filter(Boolean))]
      .filter((id) => { const drawing = this._drawing(id); return drawing && !drawing.locked; });
    if (!list.length) throw makeError('Görünürlüğü değiştirilecek (kilitsiz) nesne yok.', 'selection_required');
    if (this.dirty) throw makeError('Önce draft’i Uygula veya Vazgeç.', 'draft_pending');
    const patches = list.map((id) => ({ id, patch: { visible: Boolean(visible) } }));
    return this._objectTransaction(
      patches.map((item) => ({ type: 'visibility', ...item })),
      () => this._applyPatches(patches),
    );
  }

  async setLockedMany(ids = [], locked = true) {
    const list = [...new Set(asArray(ids).map(idOf).filter(Boolean))]
      .filter((id) => this._drawing(id));
    if (!list.length) throw makeError('Kilitlenecek nesne yok.', 'selection_required');
    if (this.dirty) throw makeError('Önce draft’i Uygula veya Vazgeç.', 'draft_pending');
    const patches = list.map((id) => ({ id, patch: { locked: Boolean(locked) } }));
    return this._objectTransaction(
      patches.map((item) => ({ type: 'lock', ...item })),
      () => this._applyPatches(patches),
    );
  }

  /** Kopyalama adapter'ı (chart.drawings.add) main.js'ten enjekte edilir. */
  async duplicateSelected(ids = this.selectedIds) {
    const list = [...new Set(asArray(ids).map(idOf).filter(Boolean))];
    if (!list.length) throw makeError('Kopyalanacak nesne seç.', 'selection_required');
    if (typeof this.duplicate !== 'function') throw makeError('Kopyalama API’sı hazır değil.', 'duplicate_unsupported');
    for (const id of list) this._assertObjectAllowed(id, 'edit');
    let createdIds = [];
    const result = await this._objectTransaction([{ type: 'duplicate', ids: list }], async () => {
      createdIds = asArray(await this.duplicate(list)).map(idOf).filter(Boolean);
      return { ok: true, createdIds };
    });
    if (createdIds.length) {
      try { this.selectMany(createdIds); } catch { /* seçim yeni kimliklere geçemezse işlem yine geçerli */ }
    }
    return { ...(result ?? {}), createdIds };
  }

  /** Grup adını değiştir (transaction + kalıcılık aynı kapıdan). */
  async renameGroup(groupId, name) {
    const clean = String(name ?? '').trim();
    if (!clean) throw makeError('Grup adı gerekli.', 'group_name_required');
    if (!this.setGroups) throw makeError('Drawing grup API’sı hazır değil.', 'groups_unsupported');
    const groups = renameGroupList(this.getGroups?.() ?? [], groupId, clean);
    return this._objectTransaction([{ type: 'group', id: groupId, name: clean }], async () => {
      await this.setGroups(groups);
      return { ok: true, groups };
    });
  }

  /** Grubu çöz: nesneler silinmez, yalnız grup bağı kalkar. */
  async deleteGroup(groupId) {
    if (!this.setGroups) throw makeError('Drawing grup API’sı hazır değil.', 'groups_unsupported');
    const groups = removeGroups(this.getGroups?.() ?? [], [groupId]);
    return this._objectTransaction([{ type: 'ungroup', groupId }], async () => {
      await this.setGroups(groups);
      return { ok: true, groups };
    });
  }

  groupRows(groupId) {
    const ids = new Set(groupMembers(this.getGroups?.() ?? [], groupId));
    return this.rows().filter((row) => ids.has(row.id));
  }

  templates() {
    return normalizeDrawingTemplates(this.getTemplates?.() ?? []);
  }

  async saveTemplate(name) {
    if (!this.draft) throw makeError('Şablon için nesne seç.', 'selection_required');
    const cleanName = String(name ?? '').trim();
    if (!cleanName) throw makeError('Şablon adı gerekli.', 'template_name_required');
    if (cleanName.length > DRAWING_TEMPLATE_NAME_MAX) throw makeError(`Şablon adı Vela 0.11.5 için en fazla ${DRAWING_TEMPLATE_NAME_MAX} karakter olabilir.`, 'template_name_too_long');
    if (this.errors.length || this.unsupported.length) throw makeError('Geçersiz veya desteklenmeyen draft ile şablon kaydedilemez.', 'style_validation_failed');
    const settings = templateSettings(this.draft);
    this._assertPreferenceAllowed('template_save', { templateType: this.draft.type, name: cleanName, settings });
    if (typeof this.saveTemplateCallback !== 'function') throw makeError('Şablon kaydetme API’sı hazır değil.', 'template_save_unsupported');
    await this.saveTemplateCallback(this.draft.type, cleanName, settings);
    this._emit();
    return { type: this.draft.type, name: cleanName, settings };
  }

  async deleteTemplate(name, type = this.draft?.type) {
    this._assertPreferenceAllowed('template_delete', { templateType: type, name: String(name) });
    if (typeof this.deleteTemplateCallback !== 'function') throw makeError('Şablon silme API’sı hazır değil.', 'template_delete_unsupported');
    await this.deleteTemplateCallback(type, String(name));
    this._emit();
    return true;
  }

  applyTemplate(name) {
    const template = this.templates().find((item) => item.name === String(name) && item.type === this.draft?.type);
    if (!template) throw makeError('Bu nesne tipi için şablon bulunamadı.', 'template_not_found');
    if (template.settings.props) throw makeError('Bu şablonun props alanı Vela stiline uydurulamaz.', 'template_props_unsupported');
    return this.patch({ style: template.settings.style ?? {}, ...(template.settings.text !== undefined ? { text: template.settings.text } : {}) });
  }

  async setTheme(theme) {
    if (!['dark', 'light'].includes(theme)) throw makeError('Desteklenen tema: dark veya light.', 'theme_unsupported');
    this._assertPreferenceAllowed('theme', { theme });
    if (typeof this.onTheme !== 'function') throw makeError('Tema değişikliği hazır değil.', 'theme_unsupported');
    await this.onTheme(theme);
    return theme;
  }

  destroy() {
    // Tüm teardown yolları (sheet close, scope değişimi, panel değiştirme)
    // dirty draft’i sessizce düşürmesin; önce orijinallere dön.
    if (this.dirty) this.cancel();
    this.preview.cancel('Stil paneli kapatıldı.');
    const hadSelection = this.selectedIds.length > 0;
    this.selectedIds = [];
    if (hadSelection) this._selectOnChart();
    this.selectedId = null;
    this.originals.clear();
    this.drafts.clear();
    this._syncPrimary();
  }
}

function aria(node, name, value) {
  node.setAttribute?.(name, String(value));
  return node;
}

function actionButton(label, onClick, className = 'btn sm') {
  const button = el('button', { type: 'button', className, textContent: label });
  button.onclick = onClick;
  return button;
}

function field(labelText, control) {
  return el('label', {}, el('span', { textContent: labelText }), control);
}

/** Mevcut #sheet içine mount edilen erişilebilir Araçlar/Stil/Nesne Ağacı paneli. */
export function mountDrawingStyleUI(container, controller, { onClose = null, onTools = null } = {}) {
  if (!container || !controller) throw new Error('Drawing style UI container/controller gerektirir.');
  const state = aria(el('p', { className: 'note', textContent: 'Nesne seçerek stil düzenleyin.' }), 'role', 'status');
  const tree = el('div', { className: 'object-tree', role: 'list' });
  aria(tree, 'role', 'list');
  aria(tree, 'aria-label', 'Çizim nesne ağacı');
  const styleBox = el('div', { className: 'drawing-style-controls' });
  const toolsBox = el('div', { className: 'note' }, 'Manuel çizim araçları ayrı sekmededir.');
  const groupName = el('input', { type: 'text', maxlength: '80', placeholder: 'Grup adı' });
  aria(groupName, 'aria-label', 'Yeni grup adı');
  let activeTab = 'style';
  let previewHandle = null;
  let previewGeneration = 0;
  let destroyed = false;

  const cancelScheduledPreview = () => {
    // RAF zaten çalıştıysa handle null olabilir; generation ile başlamış
    // promise sonuçlarını da geçersiz kılar.
    previewGeneration += 1;
    if (previewHandle == null) return;
    if (globalThis.cancelAnimationFrame && previewHandle.kind === 'raf') globalThis.cancelAnimationFrame(previewHandle.id);
    else if (previewHandle.kind === 'timer') globalThis.clearTimeout?.(previewHandle.id);
    previewHandle = null;
  };
  const schedulePreview = () => {
    if (destroyed) return;
    cancelScheduledPreview();
    const generation = previewGeneration;
    const run = () => {
      if (destroyed || generation !== previewGeneration) return;
      previewHandle = null;
      controller.showPreview().then((result) => {
        if (destroyed || generation !== previewGeneration) return;
        if (result?.supported === false) {
          state.textContent = `Canlı ghost desteklenmiyor${result.reason ? ` (${result.reason})` : ''}; değişiklik draft olarak tutuldu.`;
        } else if (result?.partial) {
          state.textContent = `Ghost önizlemesi kısmi: ${result.shown ?? 1} nesne gösterildi; kalıcı kayıt için Uygula.`;
        } else if (!controller.errors.length && !controller.unsupported.length) {
          state.textContent = 'Değişiklik ghost önizlemesinde; kalıcı kayıt için Uygula.';
        }
      }).catch((error) => {
        if (!destroyed && generation === previewGeneration) state.textContent = error.message;
      });
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      previewHandle = { kind: 'raf', id: globalThis.requestAnimationFrame(run) };
    } else previewHandle = { kind: 'timer', id: globalThis.setTimeout(run, 16) };
  };

  const TREE_ICONS = {
    eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
    eyeoff: 'M3 3l18 18M2 12s4-7 10-7c2 0 4 .6 5.4 1.4M12 19c-6 0-10-7-10-7s1.4-2.4 3.6-4.2',
    lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z',
    unlock: 'M7 11V8a5 5 0 0 1 9-3M5 11h14v9H5z',
    front: 'M12 3 4 7l8 4 8-4zM4 12l8 4 8-4M4 17l8 4 8-4',
    back: 'M4 7l8-4 8 4-8 4zM4 12l8 4 8-4',
    copy: 'M9 9h11v11H9zM4 15V4h11',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
    edit: 'M4 20h4L20 8l-4-4L4 16z',
  };
  const iconButton = (icon, label, onClick, className = 'icon-btn') => {
    const button = el('button', { type: 'button', className, ariaLabel: label });
    button.setAttribute('aria-label', label);
    button.title = label;
    try {
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${TREE_ICONS[icon] ?? TREE_ICONS.edit}"/></svg>`;
    } catch { button.textContent = label; }
    button.onclick = (event) => { event?.stopPropagation?.(); onClick(); };
    return button;
  };
  const collapsedGroups = new Set();
  const renderTree = () => {
    const rows = controller.rows();
    const groupIds = [...new Set(rows.map((row) => row.groupId).filter(Boolean))];
    const looseRows = rows.filter((row) => !row.groupId);
    const nodes = [];
    for (const groupId of groupIds) {
      const members = rows.filter((row) => row.groupId === groupId);
      const name = members[0]?.groupName ?? 'Grup';
      const hidden = members.every((row) => !row.visible);
      const collapsed = collapsedGroups.has(groupId);
      const header = el('div', { className: 'object-tree-group' },
        iconButton(collapsed ? 'back' : 'front', collapsed ? 'Grubu aç' : 'Grubu daralt', () => {
          if (collapsed) collapsedGroups.delete(groupId); else collapsedGroups.add(groupId);
          try { renderTree(); } catch { /* yoksay */ }
        }, 'icon-btn ghost'),
        el('strong', { className: 'grow', textContent: name }),
        el('span', { className: 's-badge', textContent: `${members.length}` }),
        iconButton(hidden ? 'eyeoff' : 'eye', hidden ? 'Grubu göster' : 'Grubu gizle', () => runObject(() => controller.setVisibleMany(members.map((row) => row.id), hidden))),
        iconButton('edit', 'Grubu yeniden adlandır', () => {
          const input = el('input', { type: 'text', value: name, maxlength: '80', placeholder: 'Grup adı', ariaLabel: 'Grup adı' });
          header.replaceChildren(input, actionButton('Kaydet', () => runObject(() => controller.renameGroup(groupId, input.value))),
            actionButton('Vazgeç', () => renderTree()));
          input.focus?.();
        }),
        iconButton('trash', 'Grubu çöz (nesneler kalır)', () => runObject(() => controller.deleteGroup(groupId))));
      nodes.push(header);
      if (!collapsed) for (const row of members) nodes.push(rowNode(row));
    }
    for (const row of looseRows) nodes.push(rowNode(row));
    tree.replaceChildren(...nodes);
    if (!rows.length) tree.append(el('p', { className: 'note', textContent: 'Grafikte çizim nesnesi yok.' }));

    function rowNode(row) {
      const item = el('div', { className: `object-tree-item${row.selected ? ' selected' : ''}`, role: 'listitem' });
      const swatch = el('span', { className: 'object-tree-swatch', ariaLabel: row.color ? 'Çizgi rengi' : 'Renk yok' });
      if (row.color) swatch.style.background = row.color; else swatch.dataset.empty = '1';
      const check = el('input', { type: 'checkbox', checked: row.selected, ariaLabel: `${row.label} seçimini çoklu seç` });
      check.onchange = () => {
        try { cancelScheduledPreview(); controller.select(row.id, { additive: true }); renderTree(); }
        catch (error) { state.textContent = error.message; }
      };
      const select = el('button', { type: 'button', className: 'row object-tree-row' });
      aria(select, 'aria-pressed', row.selected);
      aria(select, 'aria-label', `${row.label}, ${row.typeLabel}, sahip ${row.ownerLabel}, ${row.visible ? 'görünür' : 'gizli'}, ${row.locked ? 'kilitli' : 'kilitsiz'}`);
      const iconWrap = el('span', { className: 'object-tree-icon' });
      try { iconWrap.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${row.icon}"/></svg>`; } catch { /* ikon süslemesi */ }
      select.append(iconWrap, el('span', { className: 'object-tree-text' },
        el('strong', { textContent: row.label }),
        el('small', { textContent: `${row.typeLabel} · ${row.ownerLabel} · z${row.zIndex}${row.groupName ? ` · ${row.groupName}` : ''}` })));
      select.onclick = (event) => {
        try {
          cancelScheduledPreview();
          controller.select(row.id, { additive: Boolean(event?.ctrlKey || event?.metaKey) });
          setTab('style');
          renderStyle();
          renderTree();
        } catch (error) { state.textContent = error.message; }
      };
      const actions = el('div', { className: 'object-tree-actions' },
        iconButton(row.visible ? 'eye' : 'eyeoff', row.visible ? 'Gizle' : 'Göster', () => runObject(() => controller.setVisibleMany([row.id], !row.visible))),
        iconButton(row.locked ? 'unlock' : 'lock', row.locked ? 'Kilidi aç' : 'Kilitle', () => runObject(() => controller.setLockedMany([row.id], !row.locked))),
        iconButton('front', 'Öne getir', () => runObject(() => controller.reorder(row.id, 'front'))),
        iconButton('back', 'Arkaya gönder', () => runObject(() => controller.reorder(row.id, 'back'))),
        iconButton('copy', 'Kopyala', () => runObject(() => controller.duplicateSelected([row.id]))),
        iconButton('trash', 'Sil', () => runObject(() => controller.deleteSelected([row.id])), 'icon-btn danger'));
      item.append(swatch, check, select, actions);
      return item;
    }
  };

  const renderStyle = () => {
    const drawing = controller.draft;
    if (!drawing) {
      styleBox.replaceChildren(el('p', { className: 'note', textContent: 'Stil düzenlemek için Nesne Ağacı sekmesinden bir nesne seçin.' }));
      return;
    }
    const text = drawing.text ?? {};
    const style = drawing.style ?? {};
    const colorValue = String(style.lineColor ?? '#38bdf8');
    const color = el('input', { type: /^#[0-9a-f]{6}$/i.test(colorValue) ? 'color' : 'text', value: colorValue });
    const fillValue = String(style.fillColor ?? style.lineColor ?? '#38bdf8');
    const fillColor = el('input', { type: /^#[0-9a-f]{6}$/i.test(fillValue) ? 'color' : 'text', value: fillValue });
    const width = el('input', { type: 'range', min: '0.5', max: '8', step: '0.5', value: String(style.lineWidth ?? 2) });
    const opacity = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(style.fillOpacity ?? 0.18) });
    const lineStyle = el('select', {}, ...['solid', 'dashed', 'dotted'].map((value) => el('option', { value, textContent: value, selected: (style.lineStyle ?? 'solid') === value })));
    const label = el('input', { type: 'text', value: text.value ?? '', maxlength: '200' });
    const textColorValue = String(text.color ?? style.lineColor ?? '#e2e8f0');
    const textColor = el('input', { type: /^#[0-9a-f]{6}$/i.test(textColorValue) ? 'color' : 'text', value: textColorValue });
    const size = el('select', {}, ...['tiny', 'small', 'normal', 'large', 'huge', 'auto'].map((value) => el('option', { value, textContent: value, selected: (text.size ?? 'normal') === value })));
    const hAlign = el('select', {}, ...['left', 'center', 'right'].map((value) => el('option', { value, textContent: value, selected: (text.hAlign ?? 'center') === value })));
    const vAlign = el('select', {}, ...['top', 'center', 'bottom'].map((value) => el('option', { value, textContent: value, selected: (text.vAlign ?? 'center') === value })));
    const place = el('select', {}, ...['start', 'middle', 'end'].map((value) => el('option', { value, textContent: value, selected: (text.place ?? 'middle') === value })));
    const side = el('select', {}, ...['above', 'below'].map((value) => el('option', { value, textContent: value, selected: (text.side ?? 'above') === value })));
    const visible = el('input', { type: 'checkbox', checked: drawing.visible !== false });
    const locked = el('input', { type: 'checkbox', checked: Boolean(drawing.locked) });
    const zIndex = el('input', { type: 'number', step: '1', value: String(drawing.zIndex ?? 100) });
    const bold = el('input', { type: 'checkbox', checked: Boolean(text.bold) });
    const italic = el('input', { type: 'checkbox', checked: Boolean(text.italic) });
    const labeledControls = [[color, 'Çizgi rengi'], [fillColor, 'Dolgu rengi'], [width, 'Çizgi kalınlığı'], [opacity, 'Dolgu opaklığı'], [lineStyle, 'Çizgi tipi'], [label, 'Çizim etiketi'], [textColor, 'Etiket rengi'], [size, 'Yazı boyutu'], [hAlign, 'Yatay hizalama'], [vAlign, 'Dikey hizalama'], [place, 'Etiket konumu'], [side, 'Etiket tarafı'], [visible, 'Nesne görünür'], [locked, 'Nesne kilitli'], [zIndex, 'Çizim derinliği'], [bold, 'Etiket kalın'], [italic, 'Etiket italik']];
    for (const [node, labelText] of labeledControls) aria(node, 'aria-label', labelText);
    const controlCapabilities = new Map([
      [color, 'lineColor'], [fillColor, 'fillColor'], [width, 'lineWidth'], [opacity, 'fillOpacity'], [lineStyle, 'lineStyle'],
      [label, 'text'], [textColor, 'textColor'], [size, 'textSize'], [hAlign, 'textAlign'], [vAlign, 'textAlign'],
      [place, 'textAlign'], [side, 'textAlign'], [visible, 'visible'], [locked, 'locked'], [zIndex, 'zIndex'],
      [bold, 'textStyle'], [italic, 'textStyle'],
    ]);
    const capabilities = controller.capabilities ?? {};
    const disabledCapabilities = new Set();
    for (const [node, capability] of controlCapabilities) {
      if (capabilities.update === false || capabilities[capability] === false) {
        node.disabled = true;
        aria(node, 'aria-disabled', 'true');
        aria(node, 'title', 'Bu Vela renderer’ında desteklenmiyor');
        disabledCapabilities.add(capability);
      }
    }
    if (capabilities.drawingDepth === false) aria(zIndex, 'title', 'Yalnız drawing nesneleri arasında sıralanır; mum/indikatör stack’i etkilenmez.');

    const changed = (patch) => {
      cancelScheduledPreview();
      try {
        const result = controller.patch(patch);
        const problems = [
          ...result.unsupported.map((item) => `desteklenmeyen: ${item}`),
          ...result.errors.map((item) => `${item.code}: ${item.field}`),
          ...result.warnings.map((item) => `uyarı: ${item}`),
        ];
        state.textContent = problems.length ? problems.join(' · ') : 'Değişiklik ghost önizlemesinde; kalıcı kayıt için Uygula.';
        if (!result.errors.length && !result.unsupported.length) schedulePreview();
      } catch (error) { state.textContent = error.message; }
      syncDirty();
    };
    color.oninput = () => changed({ style: { lineColor: color.value } });
    fillColor.oninput = () => changed({ style: { fillColor: fillColor.value } });
    width.oninput = () => changed({ style: { lineWidth: Number(width.value) } });
    opacity.oninput = () => changed({ style: { fillOpacity: Number(opacity.value) } });
    lineStyle.onchange = () => changed({ style: { lineStyle: lineStyle.value } });
    label.oninput = () => changed({ text: { value: label.value } });
    textColor.oninput = () => changed({ text: { color: textColor.value } });
    size.onchange = () => changed({ text: { size: size.value } });
    hAlign.onchange = () => changed({ text: { hAlign: hAlign.value } });
    vAlign.onchange = () => changed({ text: { vAlign: vAlign.value } });
    place.onchange = () => changed({ text: { place: place.value } });
    side.onchange = () => changed({ text: { side: side.value } });
    visible.onchange = () => changed({ visible: visible.checked });
    locked.onchange = () => changed({ locked: locked.checked });
    zIndex.onchange = () => changed({ zIndex: Number(zIndex.value) });
    bold.onchange = () => changed({ text: { bold: bold.checked } });
    italic.onchange = () => changed({ text: { italic: italic.checked } });

    const templateName = el('input', { type: 'text', maxlength: String(DRAWING_TEMPLATE_NAME_MAX), placeholder: 'Şablon adı' });
    aria(templateName, 'aria-label', 'Yeni stil şablonu adı');
    const templateList = el('select', {}, ...controller.templates().filter((item) => item.type === drawing.type).map((item) => el('option', { value: item.name, textContent: item.name })));
    aria(templateList, 'aria-label', 'Kaydedilmiş stil şablonları');
    const theme = el('select', {}, ...['dark', 'light'].map((value) => el('option', { value, textContent: value === 'dark' ? 'Koyu' : 'Açık', selected: controller.getTheme?.() === value })));
    aria(theme, 'aria-label', 'Grafik teması');
    theme.onchange = () => controller.setTheme(theme.value).then(() => { state.textContent = 'Tema uygulandı.'; }).catch((error) => { state.textContent = error.message; });

    styleBox.replaceChildren(
      el('div', { className: 'sect', textContent: `Seçili nesne · ${drawing.type}${controller.selectedIds.length > 1 ? ` · ${controller.selectedIds.length} seçim` : ''}` }),
      field('Renk', color), field('Dolgu rengi', fillColor), field('Kalınlık', width), field('Opaklık', opacity), field('Çizgi', lineStyle),
      field('Etiket', label), field('Etiket rengi', textColor), field('Yazı boyutu', size),
      field('Yatay hizalama', hAlign), field('Dikey hizalama', vAlign), field('Etiket konumu', place), field('Etiket tarafı', side),
      el('div', { className: 'check-row' }, bold, italic, el('span', { className: 'note', textContent: 'Kalın / italik etiket' })),
      el('div', { className: 'check-row' }, visible, el('span', { textContent: 'Görünür' }), locked, el('span', { textContent: 'Kilitli' })),
      field('Derinlik (z)', zIndex),
      el('div', { className: 'preset-row' }, ...Object.keys(STYLE_PRESETS).map((name) => actionButton(name, () => {
        cancelScheduledPreview();
        try {
          const result = controller.preset(name);
          renderStyle();
          if (!result.errors.length && !result.unsupported.length) schedulePreview();
          else state.textContent = 'Preset desteklenmeyen veya geçersiz alan içeriyor; draft iptal edilmedi.';
        } catch (error) { state.textContent = error.message; }
      }))),
      el('div', { className: 'template-row' }, templateList,
        actionButton('Şablonu uygula', () => {
          if (!templateList.value) { state.textContent = 'Uygulanacak şablon seç.'; return; }
          cancelScheduledPreview();
          try {
            const result = controller.applyTemplate(templateList.value);
            renderStyle();
            if (!result.errors.length && !result.unsupported.length) schedulePreview();
            else state.textContent = 'Şablon desteklenmeyen veya geçersiz alan içeriyor; draft iptal edilmedi.';
          } catch (error) { state.textContent = error.message; }
        }),
        templateName,
        actionButton('Şablonu kaydet', async () => {
          try { await controller.saveTemplate(templateName.value); state.textContent = 'Şablon kaydedildi.'; renderStyle(); }
          catch (error) { state.textContent = error.message; }
        })),
      field('Tema', theme),
      el('p', { className: 'note', textContent: disabledCapabilities.size
        ? `Bu renderer’da desteklenmeyen kontroller devre dışı: ${[...disabledCapabilities].join(', ')}. Per-label yazı tipi ve props alanları uydurulmaz.`
        : 'Per-label yazı tipi ve props alanları Vela 0.11.5 için uydurulmaz; desteklenmeyen giriş açıkça bildirilir.' }),
    );
  };

  async function runObject(callback) {
    cancelScheduledPreview();
    try {
      const result = await callback();
      state.textContent = result?.warning ?? 'Nesne işlemi kaydedildi.';
      renderTree(); renderStyle(); syncDirty();
    } catch (error) { state.textContent = error.message; }
  }

  const setTab = (name) => {
    activeTab = name;
    tree.hidden = name !== 'tree';
    styleBox.hidden = name !== 'style';
    toolsBox.hidden = name !== 'tools';
    groupName.hidden = name !== 'tree';
    objectTools.hidden = name !== 'tree';
    applyButton.hidden = name !== 'style';
    cancelButton.hidden = name !== 'style';
    for (const button of tablist.children) {
      const selected = button.dataset.tab === name;
      aria(button, 'aria-selected', selected);
      button.tabIndex = selected ? 0 : -1;
    }
    if (name === 'tree') renderTree();
    if (name === 'style') renderStyle();
  };
  const activateTab = (name) => {
    if (name === 'tools' && onTools) onTools();
    else setTab(name);
  };
  const tabNames = ['tools', 'style', 'tree'];
  const tablist = el('div', { className: 'drawing-style-tabs', role: 'tablist' });
  aria(tablist, 'role', 'tablist');
  tablist.append(...tabNames.map((name) => {
    const button = el('button', {
      type: 'button', role: 'tab',
      textContent: name === 'tools' ? 'Araçlar' : name === 'style' ? 'Stil' : 'Nesne Ağacı',
      onclick: () => activateTab(name),
    });
    button.dataset.tab = name;
    aria(button, 'role', 'tab');
    aria(button, 'aria-selected', name === activeTab);
    return button;
  }));
  const tabButtons = [...tablist.children];
  const tabPanels = { tools: toolsBox, style: styleBox, tree };
  for (const [index, button] of tabButtons.entries()) {
    const name = tabNames[index];
    const panel = tabPanels[name];
    const tabId = `drawing-style-tab-${name}`;
    const panelId = `drawing-style-panel-${name}`;
    aria(button, 'id', tabId);
    aria(button, 'aria-controls', panelId);
    aria(panel, 'id', panelId);
    aria(panel, 'aria-labelledby', tabId);
    if (name !== 'tree') aria(panel, 'role', 'tabpanel');
    button.tabIndex = name === activeTab ? 0 : -1;
    button.onkeydown = (event) => {
      let nextIndex = null;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabButtons.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabButtons.length) % tabButtons.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabButtons.length - 1;
      if (nextIndex == null) return;
      event.preventDefault();
      if (destroyed) return;
      activateTab(tabNames[nextIndex]);
      if (!destroyed) tabButtons[nextIndex]?.focus?.();
    };
  }
  const applyButton = actionButton('Uygula', async () => {
    cancelScheduledPreview();
    try {
      const result = await controller.apply();
      state.textContent = result?.status === 'unchanged' ? 'Değişiklik yok.' : 'Stil uygulandı; tek işlemde kaydedildi.';
      renderTree(); renderStyle(); syncDirty();
    } catch (error) { state.textContent = error.message; syncDirty(); }
  }, 'btn main');
  const cancelButton = actionButton('Vazgeç', () => {
    cancelScheduledPreview();
    controller.cancel(); renderStyle(); syncDirty();
    state.textContent = 'Değişiklikler geri alındı; nesne eski hâlinde.';
  });
  // Kapatma davranışı: kaydedilmemiş draft sessizce ÇÖPE ATILMAZ. Önce
  // kullanıcıya "Uygula / Vazgeç" hatırlatılır; boş panel tek dokunuşta kapanır.
  const dirtyCount = () => {
    const summary = controller.changeSummary?.();
    if (summary) return summary.count;
    return controller.dirty ? 1 : 0;
  };
  // "Kapat": kaydedilmemiş draft'ı sessizce çöpe atmaz; önce kaydet/geri al.
  const cancelDraftOrClose = () => {
    cancelScheduledPreview();
    if (dirtyCount()) {
      state.textContent = 'Kaydedilmemiş değişiklik var: “Uygula” ile kaydet ya da “Vazgeç” ile geri al, sonra kapat.';
      applyButton.dataset.attention = '1';
      applyButton.focus?.();
      return;
    }
    onClose?.();
  };
  // Escape: panelden çıkış niyeti; draft geri alınır ve durum açıkça yazılır.
  const escapeAction = () => {
    cancelScheduledPreview();
    if (controller.dirty) {
      controller.cancel();
      renderStyle();
      syncDirty();
      state.textContent = 'Değişiklikler geri alındı; nesne önceki hâlinde.';
      return;
    }
    onClose?.();
  };
  const closeButton = actionButton('Kapat', () => cancelDraftOrClose());

  /** Footer'ı draft durumuna göre günceller (sayaç + uyarı rengi). */
  function syncDirty() {
    const summary = controller.changeSummary?.() ?? { count: 0, labels: [] };
    const dirty = summary.count > 0;
    applyButton.textContent = dirty ? `Uygula (${summary.count})` : 'Uygula';
    applyButton.dataset.dirty = dirty ? '1' : '0';
    if (dirty) delete applyButton.dataset.attention;
    if (!dirty || controller.errors.length || controller.unsupported.length) return;
    const labels = summary.labels.slice(0, 4).join(', ');
    state.textContent = `${summary.count} nesne · ${labels}${summary.labels.length > 4 ? '…' : ''} · kaydetmek için Uygula`;
  }
  const groupButton = actionButton('Seçili grubla', () => runObject(() => controller.groupSelected(groupName.value)));
  const ungroupButton = actionButton('Gruptan çıkar', () => runObject(() => controller.ungroupSelected()));
  const duplicateButton = actionButton('Kopyala', () => runObject(() => controller.duplicateSelected()), 'btn sm');
  const deleteButton = actionButton('Seçili nesneleri sil', () => runObject(() => controller.deleteSelected()), 'btn danger');
  const objectTools = el('div', { className: 'object-tree-tools' }, groupName, groupButton, ungroupButton, duplicateButton, deleteButton);
  container.replaceChildren(
    tablist, tree, styleBox, toolsBox, objectTools,
    state,
    el('div', { className: 'acts' }, applyButton, cancelButton, closeButton),
  );
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    escapeAction();
  };
  const onDocumentKeyDown = (event) => {
    if (destroyed || event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    escapeAction();
  };
  container.addEventListener('keydown', onKeyDown);
  globalThis.document?.addEventListener?.('keydown', onDocumentKeyDown);
  // Controller kendi emit'lerinde paneli bilgilendirir; footer sayacı buradan
  // beslenir (draft -> "Uygula (n)").
  const previousOnChange = controller.onChange;
  controller.onChange = (...args) => {
    try { previousOnChange?.(...args); } catch { /* UI hatası state'i bozmaz */ }
    syncDirty();
  };
  renderTree(); renderStyle(); setTab(activeTab); syncDirty();
  const initialTab = [...tablist.children].find((button) => button.dataset.tab === activeTab) ?? tablist.children[0];
  initialTab?.focus?.();
  return {
    renderTree, renderStyle, setTab,
    destroy: () => {
      destroyed = true;
      cancelScheduledPreview();
      container.removeEventListener('keydown', onKeyDown);
      globalThis.document?.removeEventListener?.('keydown', onDocumentKeyDown);
      controller.destroy();
    },
  };
}
