// localStorage için küçük, test edilebilir yazım/geri alma katmanı.
// localStorage çok anahtarlı atomik işlem sunmaz; bu modül önce tüm değerleri
// serileştirir, önceki ham kayıtları snapshot'lar ve bir yazım başarısız olursa
// dokunulan anahtarları eski ham değerlerine döndürmeyi dener. Geri alma da
// başarısız olursa sonuç açıkça `rollbackIncomplete` taşır; sessizce başarı
// reported edilmez.
import { classifyStorageError, reportStorageFailure, STORAGE_REASONS } from './ui-helpers.js';

const storageBox = (storage) => storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
const fullKey = (key) => String(key).startsWith('borsam.') ? String(key) : `borsam.${key}`;
const normalizeEntries = (entries) => {
  const list = Array.isArray(entries) ? entries : Object.entries(entries ?? {});
  const byKey = new Map();
  for (const entry of list) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    byKey.set(fullKey(entry[0]), entry[1]);
  }
  return [...byKey.entries()];
};

/** Ham localStorage değerlerini (null = kayıt yok) snapshot'lar. */
export function captureStorage(keys, storage = null) {
  const box = storageBox(storage);
  if (!box) return { ok: false, reason: STORAGE_REASONS.unavailable, values: new Map() };
  const values = new Map();
  for (const key of normalizeEntries(keys.map((key) => [key, null])).map(([key]) => key)) {
    try { values.set(key, box.getItem(key)); }
    catch (error) {
      return { ok: false, reason: classifyStorageError(error), key, error, values };
    }
  }
  return { ok: true, values };
}

function restoreRaw(box, values, keys) {
  const errors = [];
  for (const key of keys) {
    if (!values.has(key)) continue;
    const previous = values.get(key);
    try {
      if (previous == null) box.removeItem(key);
      else box.setItem(key, previous);
    } catch (error) { errors.push({ key, error, reason: classifyStorageError(error) }); }
  }
  return errors;
}

/**
 * Birden çok değeri tek denemede yazar. Başarısız yazımdan sonra önceki ham
 * kayıtları geri yükler; `result.rollback.ok === false` ise kalıcı state'in
 * gerçekten eski hâle döndüğünü söylemez.
 */
export function writeStorageBatch(entries, { storage = null, report = true } = {}) {
  const box = storageBox(storage);
  if (!box) return { ok: false, reason: STORAGE_REASONS.unavailable, rollback: { ok: true, errors: [] } };
  const list = normalizeEntries(entries);
  if (!list.length) return { ok: true, written: 0 };

  // Hiçbir setItem/removeItem çağrısından önce serialization ve snapshot yap.
  const payloads = [];
  for (const [key, value] of list) {
    let payload;
    try {
      payload = JSON.stringify(value);
      if (payload === undefined) throw new Error('JSON.stringify undefined döndürdü');
    } catch (error) {
      if (report) reportStorageFailure(STORAGE_REASONS.serialize, { key, error });
      return { ok: false, reason: STORAGE_REASONS.serialize, key, error, written: 0, rollback: { ok: true, errors: [] } };
    }
    payloads.push([key, payload]);
  }
  const snapshot = captureStorage(payloads.map(([key]) => key), box);
  if (!snapshot.ok) {
    if (report) reportStorageFailure(snapshot.reason, { key: snapshot.key, error: snapshot.error });
    return { ...snapshot, written: 0, rollback: { ok: true, errors: [] } };
  }

  const touched = [];
  for (const [key, payload] of payloads) {
    touched.push(key); // setItem hata attıktan sonra bile kayıt kısmen yazılmış olabilir.
    try { box.setItem(key, payload); }
    catch (error) {
      const reason = classifyStorageError(error);
      if (report) reportStorageFailure(reason, { key, error });
      const rollbackErrors = restoreRaw(box, snapshot.values, touched);
      return {
        ok: false, reason, key, error, written: touched.length - 1,
        rollback: { ok: rollbackErrors.length === 0, errors: rollbackErrors },
        rollbackIncomplete: rollbackErrors.length > 0,
      };
    }
  }
  return { ok: true, written: payloads.length, keys: payloads.map(([key]) => key) };
}

/** captureStorage snapshot'ını ham değerleriyle geri yükler. */
export function restoreStorageSnapshot(snapshot, { storage = null, report = true } = {}) {
  const box = storageBox(storage);
  if (!box) return { ok: false, reason: STORAGE_REASONS.unavailable, rollbackIncomplete: true };
  if (!snapshot?.ok) return { ok: false, reason: snapshot?.reason ?? STORAGE_REASONS.unavailable, rollbackIncomplete: true };
  const errors = restoreRaw(box, snapshot.values, [...snapshot.values.keys()]);
  if (errors.length) {
    if (report) reportStorageFailure(errors[0].reason, { key: errors[0].key, error: errors[0].error });
    return { ok: false, reason: errors[0].reason, errors, rollbackIncomplete: true };
  }
  return { ok: true, restored: snapshot.values.size };
}

export function storageFailureError(result, fallback = 'Yerel depolamaya yazılamadı.') {
  const message = result?.rollbackIncomplete
    ? `${fallback} Geri alma da doğrulanamadı; kalıcı state kısmen farklı olabilir.`
    : fallback;
  return Object.assign(new Error(message), {
    code: result?.rollbackIncomplete ? 'storage_rollback_incomplete' : 'storage_write_failed',
    reason: result?.reason ?? 'write_failed',
    key: result?.key ?? null,
    cause: result?.error ?? null,
    result,
  });
}
