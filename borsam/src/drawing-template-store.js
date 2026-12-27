const clone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
const asError = (message, code, details = undefined) => Object.assign(new Error(message), { code, ...(details ? { details } : {}) });

/** Vela 0.11.5 sanitizeToolTemplates() TEMPLATE_NAME_MAX değeridir. */
export const DRAWING_TEMPLATE_NAME_MAX = 60;

/** Geometri/props/meta içermeyen, Vela DrawingToolDefaults şekilli şablon. */
export function templateSettings(drawing) {
  if (!drawing) throw asError('Şablon için drawing gerekli.', 'drawing_required');
  return {
    style: clone(drawing.style ?? {}),
    ...(drawing.text !== undefined ? { text: clone(drawing.text) } : {}),
  };
}

export function normalizeDrawingTemplates(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.filter((item) => {
    const type = String(item?.type ?? '');
    const name = String(item?.name ?? '').trim();
    if (!type || !name || !item?.settings || typeof item.settings !== 'object' || Array.isArray(item.settings)) return false;
    const key = `${type}\u0000${name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((item) => ({
    type: String(item.type),
    // Eski local veriyi sessizce kısaltmayalım; yeni yazmalarda Vela sınırı enforced edilir.
    name: String(item.name).trim(),
    settings: {
      ...(item.settings.style && typeof item.settings.style === 'object' && !Array.isArray(item.settings.style) ? { style: clone(item.settings.style) } : {}),
      ...(item.settings.text && typeof item.settings.text === 'object' && !Array.isArray(item.settings.text) ? { text: clone(item.settings.text) } : {}),
      ...(item.settings.props && typeof item.settings.props === 'object' && !Array.isArray(item.settings.props) ? { props: clone(item.settings.props) } : {}),
    },
    ...(item.updatedAt != null ? { updatedAt: item.updatedAt } : {}),
  })).slice(0, 100);
}

export function nativeDrawingTemplateRows(native) {
  return Object.entries(native && typeof native === 'object' ? native : {}).flatMap(([type, list]) =>
    (Array.isArray(list) ? list : []).map((item) => ({ type, name: item?.name, settings: item?.settings })));
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}
const sameNative = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));

function containsRequested(requested, actual) {
  if (Object.is(requested, actual)) return true;
  if (Array.isArray(requested)) {
    return Array.isArray(actual) && requested.length === actual.length
      && requested.every((item, index) => containsRequested(item, actual[index]));
  }
  if (requested && actual && typeof requested === 'object' && typeof actual === 'object' && !Array.isArray(actual)) {
    return Object.entries(requested).every(([key, value]) => Object.hasOwn(actual, key) && containsRequested(value, actual[key]));
  }
  return false;
}

/**
 * Vela defaults ekleyebilir; bu nedenle istenen alanların hepsinin korunması
 * yeterlidir. İstenen alan eksikse Vela write'i sessizce yutmuş demektir.
 */
export function templateSettingsApplied(requested, actual) {
  if (!requested || !actual || typeof requested !== 'object' || typeof actual !== 'object') return false;
  return ['style', 'text', 'props'].every((section) =>
    requested[section] === undefined || containsRequested(requested[section], actual[section]));
}

/**
 * Native Vela template store + app-side localStorage yedek. Native write
 * doğrulanmadan local write yapılamaz; böylece iki store arasında sessiz
 * divergence oluşmaz. Snapshot replace API'si rollback için zorunludur.
 */
export class DrawingTemplateStore {
  constructor({
    loadLocal = () => [], saveLocal = () => {}, getNative = () => ({}), nativeAvailable = () => true,
    saveNative = null, removeNative = null, replaceNative = null, now = () => Date.now(),
  } = {}) {
    this.loadLocal = loadLocal;
    this.saveLocal = saveLocal;
    this.getNative = getNative;
    this.nativeAvailable = nativeAvailable;
    this.saveNative = saveNative;
    this.removeNative = removeNative;
    this.replaceNative = replaceNative;
    this.now = now;
  }

  nativeRows() {
    if (this.nativeAvailable && !this.nativeAvailable()) return [];
    return normalizeDrawingTemplates(nativeDrawingTemplateRows(this.getNative?.()));
  }

  list() {
    const local = normalizeDrawingTemplates(this.loadLocal?.());
    const native = this.nativeRows();
    const byKey = new Map([...local, ...native].map((item) => [`${item.type}\u0000${item.name}`, item]));
    return [...byKey.values()];
  }

  _name(type, name, { limit = true } = {}) {
    const cleanType = String(type ?? '').trim();
    const cleanName = String(name ?? '').trim();
    if (!cleanType || !cleanName) throw asError('Şablon tipi ve adı gerekli.', 'template_name_required');
    if (limit && cleanName.length > DRAWING_TEMPLATE_NAME_MAX) {
      throw asError(`Şablon adı Vela 0.11.5 için en fazla ${DRAWING_TEMPLATE_NAME_MAX} karakter olabilir.`, 'template_name_too_long');
    }
    return { cleanType, cleanName };
  }

  _assertNativeSaveApis() {
    if (this.nativeAvailable && !this.nativeAvailable()) {
      throw asError('Vela tool template API’leri hazır değil; şablon kaydedilmedi.', 'template_save_unsupported');
    }
    if (typeof this.getNative !== 'function' || typeof this.saveNative !== 'function' || typeof this.replaceNative !== 'function') {
      throw asError('Vela tool template write/rollback API’leri hazır değil; şablon kaydedilmedi.', 'template_save_unsupported');
    }
  }

  async _restore(snapshot) {
    if (typeof this.replaceNative !== 'function') throw new Error('Native snapshot replace API’sı yok.');
    await this.replaceNative(snapshot);
    if (!sameNative(snapshot, this.getNative())) throw new Error('Native snapshot doğrulanamadı.');
  }

  async save(type, name, settings) {
    const { cleanType, cleanName } = this._name(type, name);
    this._assertNativeSaveApis();
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      throw asError('Şablon settings geçersiz.', 'template_settings_invalid');
    }
    const snapshot = this.getNative();
    let after;
    try {
      await this.saveNative(cleanType, cleanName, clone(settings));
      after = this.getNative();
    } catch (error) {
      try { await this._restore(snapshot); } catch (rollbackError) {
        throw asError(`Şablon yazımı ve native rollback başarısız: ${rollbackError.message}`, 'template_save_rollback_failed', { cause: error.message });
      }
      throw error;
    }
    const saved = normalizeDrawingTemplates(nativeDrawingTemplateRows(after))
      .find((item) => item.type === cleanType && item.name === cleanName);
    if (!saved || !templateSettingsApplied(settings, saved.settings)) {
      try { await this._restore(snapshot); } catch (rollbackError) {
        throw asError(`Vela şablonu doğrulanamadı ve native snapshot geri alınamadı: ${rollbackError.message}`, 'template_save_rollback_failed');
      }
      throw asError('Vela şablonu kaydetmedi veya istenen alanları uygulamadı; lokal yedek yazılmadı.', 'template_save_not_applied');
    }
    const next = this.list().filter((item) => !(item.type === cleanType && item.name === cleanName));
    next.push({ type: cleanType, name: cleanName, settings: clone(settings), updatedAt: this.now() });
    await this.saveLocal(next);
    return { type: cleanType, name: cleanName, settings: clone(settings), native: true };
  }

  async remove(type, name) {
    const { cleanType, cleanName } = this._name(type, name, { limit: false });
    if (this.nativeAvailable && !this.nativeAvailable()) {
      throw asError('Vela tool template API’leri hazır değil; şablon silinmedi.', 'template_delete_unsupported');
    }
    if (typeof this.getNative !== 'function' || typeof this.removeNative !== 'function' || typeof this.replaceNative !== 'function') {
      throw asError('Vela tool template delete/rollback API’leri hazır değil; şablon silinmedi.', 'template_delete_unsupported');
    }
    const snapshot = this.getNative();
    const hadNative = this.nativeRows().some((item) => item.type === cleanType && item.name === cleanName);
    try {
      await this.removeNative(cleanType, cleanName);
      const stillNative = this.nativeRows().some((item) => item.type === cleanType && item.name === cleanName);
      if (hadNative && stillNative) throw asError('Vela şablonu silmedi; lokal yedek değiştirilmedi.', 'template_delete_not_applied');
    } catch (error) {
      try { await this._restore(snapshot); } catch (rollbackError) {
        throw asError(`Şablon silme ve native rollback başarısız: ${rollbackError.message}`, 'template_delete_rollback_failed', { cause: error.message });
      }
      throw error;
    }
    const next = this.list().filter((item) => !(item.type === cleanType && item.name === cleanName));
    await this.saveLocal(next);
    return { ok: true, native: hadNative };
  }
}
