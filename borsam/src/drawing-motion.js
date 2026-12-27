// Ortak drawing motion policy. Takvim/rAF dışarıdan enjekte edilir; DOM'a bağımlı değildir.

export const easeOutCubic = (t) => 1 - ((1 - Math.max(0, Math.min(1, t))) ** 3);
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerpAnchor = (a, b, t) => ({
  ...a,
  ...(a.time != null && b.time != null ? { time: lerp(a.time, b.time, t) } : {}),
  ...(a.price != null && b.price != null ? { price: lerp(a.price, b.price, t) } : {}),
});

export function abortError(message = 'Animasyon iptal edildi.') {
  const error = new Error(message);
  error.name = 'AbortError';
  error.code = 'aborted';
  return error;
}

export function createMotionPolicy({
  reducedMotion = null,
  now = () => Date.now(),
  raf = null,
  cancelRaf = null,
  setTimer = null,
  clearTimer = null,
  matchMedia = null,
} = {}) {
  const media = matchMedia ?? globalThis.matchMedia?.bind(globalThis) ?? null;
  const prefersReduced = () => reducedMotion == null ? Boolean(media?.('(prefers-reduced-motion: reduce)')?.matches) : Boolean(reducedMotion);
  const requestFrame = raf ?? globalThis.requestAnimationFrame?.bind(globalThis) ?? null;
  const cancelFrame = cancelRaf ?? globalThis.cancelAnimationFrame?.bind(globalThis) ?? null;
  const schedule = requestFrame
    ? (callback) => ({ kind: 'raf', id: requestFrame(callback) })
    : (callback) => {
      const fn = setTimer ?? globalThis.setTimeout?.bind(globalThis);
      if (!fn) throw new Error('Animasyon zamanlayıcısı bulunamadı.');
      return { kind: 'timer', id: fn(() => callback(Date.now()), 16) };
    };
  const cancel = (handle) => {
    if (!handle) return;
    if (handle.kind === 'raf') cancelFrame?.(handle.id);
    else (clearTimer ?? globalThis.clearTimeout?.bind(globalThis))?.(handle.id);
  };
  return { prefersReduced, now, schedule, cancel };
}

/**
 * from/to arasında ease-out animasyonu çalıştırır. Reduced motion ve duration=0
 * durumda yalnız final kareyi yazar; signal abort edince önceki frame yazılmaz.
 */
export async function animateValue({
  from = 0,
  to = 1,
  duration = 280,
  signal = null,
  onFrame = () => {},
  policy = createMotionPolicy(),
} = {}) {
  if (signal?.aborted) throw abortError();
  const reduced = policy.prefersReduced?.() ?? false;
  const total = Math.max(0, Number(duration) || 0);
  if (reduced || total === 0 || from === to) {
    await onFrame(1);
    return 1;
  }
  const start = policy.now();
  return new Promise((resolve, reject) => {
    let handle = null;
    let done = false;
    const cleanup = () => {
      if (handle) policy.cancel(handle);
      handle = null;
      signal?.removeEventListener?.('abort', onAbort);
    };
    const finish = (error = null) => {
      if (done) return;
      done = true;
      cleanup();
      if (error) reject(error); else resolve(1);
    };
    const onAbort = () => finish(abortError());
    signal?.addEventListener?.('abort', onAbort, { once: true });
    const frame = () => {
      if (done) return;
      const elapsed = Math.max(0, policy.now() - start);
      const linear = Math.min(1, elapsed / total);
      const eased = easeOutCubic(linear);
      Promise.resolve(onFrame(eased)).then(() => {
        if (done) return;
        if (linear >= 1) finish();
        else handle = policy.schedule(frame);
      }).catch((error) => finish(error));
    };
    handle = policy.schedule(frame);
  });
}

export async function animateAnchors({
  from = [], to = [], duration = 280, signal = null, onFrame = () => {}, policy = createMotionPolicy(),
} = {}) {
  const count = Math.max(from.length, to.length);
  await animateValue({
    from: 0,
    to: 1,
    duration,
    signal,
    policy,
    onFrame: async (t) => {
      const anchors = Array.from({ length: count }, (_, index) => {
        const a = from[Math.min(index, from.length - 1)];
        const b = to[Math.min(index, to.length - 1)];
        return a && b ? lerpAnchor(a, b, t) : (t >= 1 ? b : a);
      }).filter(Boolean);
      await onFrame(anchors, t);
    },
  });
  // Final anchors her zaman tam hedef değeriyle yazılır.
  await onFrame(to.map((anchor) => ({ ...anchor })), 1);
}

export function motionDuration(base = 280, { reducedMotion = false, scale = 1 } = {}) {
  if (reducedMotion) return 0;
  return Math.max(0, Math.min(1200, Math.round(Number(base) * Number(scale || 1))));
}
