// Kalıcı Vela store'ına dokunmayan preview yaşam döngüsü.
// Ghost/thumbnail renderer'ı adapter olarak enjekte edilir; preview history/undo/keep üretmez.
import { normalizeDrawingSpec } from './drawing-model.js';

const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));

export class DrawingPreview {
  constructor({ show = null, hide = null, thumbnail = null, onChange = null } = {}) {
    this.showAdapter = show;
    this.hideAdapter = hide;
    this.thumbnailAdapter = thumbnail;
    this.onChange = onChange;
    this.current = null;
  }

  emit() {
    try { this.onChange?.(this.current ? clone(this.current) : null); } catch { /* preview UI hatası state'i bozmaz */ }
  }

  show(specs, { scopeKey, proposalId = null, metadata = {} } = {}) {
    if (!scopeKey) throw Object.assign(new Error('Preview scope gerekli.'), { code: 'scope_required' });
    const list = (Array.isArray(specs) ? specs : [specs]).filter(Boolean).map((spec) => normalizeDrawingSpec(spec, {
      owner: spec?.meta?.owner ?? 'ai', source: spec?.meta?.source ?? 'preview', proposalId,
    }));
    const current = {
      scopeKey, proposalId, specs: clone(list), metadata: clone(metadata),
      createdAt: Date.now(), preview: true, persistent: false,
    };
    // Önce mevcut ghost'u temizle; kalıcı drawing/history API'si çağırılmaz.
    if (this.current) this.hideAdapter?.(this.current);
    let adapterResult = null;
    try {
      adapterResult = this.showAdapter?.(clone(list), { scopeKey, proposalId, preview: true }) ?? null;
    } catch (error) {
      this.current = null;
      this.emit();
      throw error;
    }
    // Adapter açıkça capability/reason dönerse onu UI'a taşı; aksi halde
    // injected schematic preview'nin legacy sözleşmesi korunur.
    current.supported = adapterResult?.supported !== false;
    current.reason = adapterResult?.reason ?? null;
    current.shown = adapterResult?.shown ?? (current.supported ? list.length : 0);
    current.partial = Boolean(adapterResult?.partial);
    current.adapterResult = clone(adapterResult);
    this.current = current;
    this.emit();
    return clone(current);
  }

  update(specs, options = {}) {
    if (!this.current) throw Object.assign(new Error('Önce preview açılmalı.'), { code: 'preview_not_active' });
    return this.show(specs, { ...this.current, ...options });
  }

  get scopeKey() { return this.current?.scopeKey ?? null; }
  get active() { return Boolean(this.current && this.current.supported !== false); }

  thumbnail(options = {}) {
    if (!this.active) return null;
    return this.thumbnailAdapter?.(clone(this.current.specs), { ...this.current, ...options }) ?? null;
  }

  cancel(reason = 'Preview iptal edildi.') {
    if (!this.current) return { cancelled: false, reason };
    const previous = this.current;
    this.current = null;
    // Yalnız preview adapter'ı; Vela drawings.fromJSON/remove/clear/keep yok.
    this.hideAdapter?.(previous);
    this.emit();
    return { cancelled: true, reason, scopeKey: previous.scopeKey, proposalId: previous.proposalId };
  }

  invalidate(scopeKey = null, reason = 'Kapsam değişti.') {
    if (!this.current || (scopeKey && this.current.scopeKey !== scopeKey)) return { invalidated: false };
    return { invalidated: true, ...this.cancel(reason) };
  }

  clear() { return this.cancel('Preview temizlendi.'); }
}

export function createDrawingPreview(options) {
  return new DrawingPreview(options);
}

export function previewSummary(preview) {
  if (!preview) return null;
  return {
    scopeKey: preview.scopeKey,
    proposalId: preview.proposalId,
    count: preview.specs?.length ?? 0,
    shown: preview.shown ?? 0,
    supported: preview.supported !== false,
    persistent: false,
    preview: true,
  };
}
