// Çizim/uygulama state'inin yerel depolamaya sürekliliği (autosave).
//
// DENETİM 2027-01-01 (A3) — kullanıcı bildirimi: "çizdiğim grafikler kayboluyor,
// ancak uygulamayı kapatınca son bıraktığım grafik duruyor".
//
// Neden olur: main.js'te keep() üç bekçiye takılırsa yazımı HİÇ yapmaz ve
// geri denemez:
//   · drawingPersistenceDepth > 0  (transaction/önizleme sırasında Vela olayları)
//   · assetId() !== currentChartAsset (sembol değişimi ile grafik kurulumu arasındaki pencere)
//   · loadedScope !== storeKey()      (TF değişti, çizim kümesi henüz yüklenmedi)
// O pencerede gelen çizim olayı sessizce düşer; kullanıcı çizimi ekranda görür,
// localStorage'da yoktur. Ayrıca kapanışta (Android uygulamayı öldürür) ve
// sayfa gizlenirken yazan hiçbir akış yoktur.
//
// Bu modül POLİTİKAYI taşır (saf, test edilebilir); ne yazacağını ve nasıl
// yazacağını çağıran enjekte eder:
//   collect() -> { ok:false, skip:'depth'|'chart'|'scope' } | { ok:true, payload }
//   write(payload) -> { ok:boolean, reason?:'quota'|'serialize'|'unavailable' }
// Kurallar:
//   · skip → kirlilik KORUNUR, sonraki tikte yeniden denenir (yazım kaybolmaz).
//   · kota/serialize hatası → kirlilik korunur + hata sayacı + tek uyarı (cooldown).
//   · başarılı yazım → kirlilik temizlenir, zaman damgası.
//   · kirliyse periyodik yedek yazım (intervalMs) + olay sonrası kısa bekleme
//     (debounceMs) + sürekli çizimde maksimum bekleme (maxWaitMs).
//   · görünüm gizlenince / sayfa kapanınca anında flush (durability).
//   · zamanlayıcılar enjekte edilir → Node/test ortamında DOM ve timer gerekmez.

export const AUTOSAVE_STATUS = Object.freeze({
  idle: 'idle', pending: 'pending', saved: 'saved', failed: 'failed',
});

export function createAutoSave({
  collect,
  write,
  now = () => Date.now(),
  setIntervalFn = null,
  clearIntervalFn = null,
  setTimeoutFn = null,
  clearTimeoutFn = null,
  intervalMs = 15_000,
  debounceMs = 400,
  maxWaitMs = 4_000,
  notifyCooldownMs = 60_000,
  onStatus = null,
  onError = null,
  logger = null,
} = {}) {
  if (typeof collect !== 'function') throw new Error('createAutoSave collect() adapter’ı gerektirir.');
  if (typeof write !== 'function') throw new Error('createAutoSave write() adapter’ı gerektirir.');

  const timers = resolveTimers({ setIntervalFn, clearIntervalFn, setTimeoutFn, clearTimeoutFn });
  const clock = () => Number(now()) || 0;

  let dirty = false;
  let firstDirtyAt = 0;
  let lastSavedAt = 0;
  let lastSkip = null;
  let lastResult = null;
  let consecutiveFailures = 0;
  let saves = 0;
  let retries = 0;
  let debounceTimer = null;
  let retryTimer = null;
  let intervalTimer = null;
  let lastNotifiedAt = 0;
  let running = false;

  const emit = () => {
    if (typeof onStatus !== 'function') return;
    try {
      onStatus({
        state: dirty ? (consecutiveFailures ? AUTOSAVE_STATUS.failed : AUTOSAVE_STATUS.pending) : AUTOSAVE_STATUS.idle,
        dirty, lastSavedAt, lastSkip, lastResult, consecutiveFailures, saves, retries,
      });
    } catch (error) { logger?.('status', error); }
  };

  const notify = (event) => {
    if (typeof onError !== 'function') return;
    const at = clock();
    if (at - lastNotifiedAt < notifyCooldownMs) return;
    lastNotifiedAt = at;
    try { onError(event); } catch (error) { logger?.('error', error); }
  };

  /** Bir yazım denemesi. Dönen: {written:true|false, skipped?:string, ok?:boolean, reason?:string} */
  const flush = (origin = 'manual') => {
    let taken;
    try { taken = collect(); } catch (error) {
      logger?.('collect', error);
      lastResult = { ok: false, reason: 'collect_failed', error: String(error?.message || error) };
      consecutiveFailures += 1;
      notify({ reason: 'collect_failed', origin, error });
      emit();
      return { written: false, ok: false, reason: 'collect_failed' };
    }
    if (!taken || taken.ok === false) {
      // Yazım yapılamadı: kirliliği KORU — sonraki tikte/olayda tekrar denenecek.
      lastSkip = taken?.skip ?? 'unavailable';
      if (origin === 'retry' || origin === 'interval') retries += 1;
      emit();
      return { written: false, skipped: lastSkip };
    }
    let result;
    try { result = write(taken.payload ?? taken); } catch (error) {
      logger?.('write', error);
      result = { ok: false, reason: 'write_threw' };
    }
    const ok = Boolean(result?.ok);
    lastResult = { ...result, at: clock(), origin };
    if (ok) {
      dirty = false;
      firstDirtyAt = 0;
      lastSkip = null;
      consecutiveFailures = 0;
      lastSavedAt = clock();
      saves += 1;
    } else {
      // Kota/serialize: veri hâlâ yazılmamış, kirli kalır; kullanıcıya bir kez söyle.
      consecutiveFailures += 1;
      notify({ reason: result?.reason ?? 'write_failed', origin, attempts: consecutiveFailures });
    }
    emit();
    return { written: ok, ok, ...(result?.reason ? { reason: result.reason } : {}) };
  };

  const schedule = () => {
    if (!timers.setTimeoutFn || debounceTimer != null) return;
    debounceTimer = timers.setTimeoutFn(() => {
      debounceTimer = null;
      if (!dirty) return;
      flush('event');
      if (dirty) scheduleRetry();
    }, debounceMs);
    debounceTimer?.unref?.();
  };

  // Bekçiler yüzünden yazılamayan kayıt sonsuza kadar askıda kalmasın:
  // kısa bir geri sarma ile tekrar dene (çizim penceresi genelde <1 sn sürer).
  const scheduleRetry = () => {
    if (!timers.setTimeoutFn) return;
    retryTimer = timers.setTimeoutFn(() => {
      retryTimer = null;
      if (!dirty) return;
      flush('retry');
      if (dirty) scheduleRetry();
    }, Math.max(500, debounceMs * 4));
    retryTimer?.unref?.();
  };

  /** Değişiklik oldu. Hemen yazmayı dene; yazılamazsa kirlilik korunur. */
  const mark = () => {
    dirty = true;
    if (!firstDirtyAt) firstDirtyAt = clock();
    // Sürekli çizimde bile en geç maxWaitMs'te bir yere düşsün.
    const waited = clock() - firstDirtyAt;
    if (waited >= maxWaitMs || debounceMs <= 0 || !timers.setTimeoutFn) {
      flush('immediate');
      if (dirty) scheduleRetry();
      return { queued: dirty };
    }
    schedule();
    emit();
    return { queued: dirty };
  };

  /** Dışarıdan (transaction commit) zaten yazıldıysa kirliliği temizle. */
  const settle = (info = {}) => {
    if (!dirty && lastResult) return false;
    dirty = false;
    firstDirtyAt = 0;
    lastSkip = null;
    consecutiveFailures = 0;
    lastSavedAt = Number(info.at) || clock();
    saves += 1;
    lastResult = { ok: true, at: lastSavedAt, origin: info.origin ?? 'external' };
    emit();
    return true;
  };

  const start = () => {
    if (running || !timers.setIntervalFn) return false;
    running = true;
    intervalTimer = timers.setIntervalFn(() => {
      if (!dirty) return;
      flush('interval');
    }, intervalMs);
    intervalTimer?.unref?.();
    return true;
  };

  const stop = () => {
    running = false;
    if (intervalTimer != null) timers.clearIntervalFn?.(intervalTimer);
    if (debounceTimer != null) timers.clearTimeoutFn?.(debounceTimer);
    if (retryTimer != null) timers.clearTimeoutFn?.(retryTimer);
    intervalTimer = null;
    debounceTimer = null;
    retryTimer = null;
    return true;
  };

  /**
   * Sayfa gizlenince / kapanınca bekleyen her şeyi hemen yaz.
   * Android'de kullanıcı uygulamayı recents'ten kapattığında ya da sistem
   * WebView'ı öldürdüğünde bu son şansımızdır.
   */
  const attachLifecycle = ({ document: doc = null, window: win = null } = {}) => {
    const d = doc ?? (typeof document !== 'undefined' ? document : null);
    const w = win ?? (typeof window !== 'undefined' ? window : null);
    const listeners = [];
    const add = (target, event, handler, options) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, handler, options);
      listeners.push([target, event, handler, options]);
    };
    const onHide = () => { flush('hidden'); };
    add(d, 'visibilitychange', () => { if (d.visibilityState === 'hidden') onHide(); });
    add(w, 'pagehide', onHide);
    add(w, 'blur', () => { if (d?.visibilityState === 'hidden') onHide(); });
    return () => {
      for (const [target, event, handler, options] of listeners) {
        try { target.removeEventListener(event, handler, options); } catch { /* yoksay */ }
      }
      listeners.length = 0;
    };
  };

  const status = () => ({
    state: dirty ? (consecutiveFailures ? AUTOSAVE_STATUS.failed : AUTOSAVE_STATUS.pending) : AUTOSAVE_STATUS.idle,
    dirty, lastSavedAt, lastSkip, lastResult, consecutiveFailures, saves, retries, running,
  });

  return { mark, flush, settle, start, stop, attachLifecycle, status, AUTOSAVE_STATUS };
}

function resolveTimers({ setIntervalFn, clearIntervalFn, setTimeoutFn, clearTimeoutFn }) {
  const hasGlobal = typeof setInterval === 'function' && typeof setTimeout === 'function';
  // Native tarayıcı zamanlayıcıları window/globalThis alıcısı ister. Bunları
  // timers nesnesinin bir metodu gibi `timers.setIntervalFn(...)` şeklinde
  // çağırmak Chromium'da "Illegal invocation" hatasına ve açılışın durmasına
  // yol açar. Hem varsayılan hem enjekte edilen fonksiyonları aynı bağlamla
  // bağlamak, start/mark/stop yollarının tarayıcıda da güvenli olmasını sağlar.
  const bindTimer = (fn) => (typeof fn === 'function' ? fn.bind(globalThis) : null);
  return {
    setIntervalFn: bindTimer(setIntervalFn ?? (hasGlobal ? setInterval : null)),
    clearIntervalFn: bindTimer(clearIntervalFn ?? (hasGlobal ? clearInterval : null)),
    setTimeoutFn: bindTimer(setTimeoutFn ?? (hasGlobal ? setTimeout : null)),
    clearTimeoutFn: bindTimer(clearTimeoutFn ?? (hasGlobal ? clearTimeout : null)),
  };
}
