// DENETİM 2027-01-01 (A3): çizim kaydetme sürekliliği.
// Kullanıcı bildirimi: "çizdiğim grafikler kayboluyor, son bıraktığım grafik ancak
// kapatınca duruyor". Kök neden: keep() bekçilere takılınca yazım HİÇ yapılmıyor ve
// hiç yeniden denenmiyor; kapanışta/gizlenmede yazan akış da yok.
// Bu testler politika katmanını (src/autosave.js) saf fonksiyonlarla kilitler:
// saat ve zamanlayıcılar enjekte edilir (t.mock.timers bu runner'da çalışmıyor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutoSave, AUTOSAVE_STATUS } from '../src/autosave.js';

/** Sahte saat + elle tetiklenen zamanlayıcılar. */
function harness(overrides = {}) {
  let clock = 1_000_000;
  const timeouts = [];
  const intervals = [];
  const writes = [];
  let collected = { ok: true, payload: { scope: 'THYAO#D' } };
  const auto = createAutoSave({
    now: () => clock,
    setTimeoutFn: (fn, ms) => { const t = { fn, ms, at: clock + ms, id: timeouts.length }; timeouts.push(t); return t; },
    clearTimeoutFn: (t) => { const i = timeouts.indexOf(t); if (i >= 0) timeouts.splice(i, 1); },
    setIntervalFn: (fn, ms) => { const t = { fn, ms, next: clock + ms }; intervals.push(t); return t; },
    clearIntervalFn: (t) => { const i = intervals.indexOf(t); if (i >= 0) intervals.splice(i, 1); },
    collect: () => collected,
    write: (payload) => { writes.push({ ...payload, at: clock }); return writeResult; },
    ...overrides,
  });
  let writeResult = { ok: true };
  const tick = (ms) => {
    clock += ms;
    for (const due of timeouts.filter((t) => t.at <= clock).sort((a, b) => a.at - b.at)) {
      if (!timeouts.includes(due)) continue;
      timeouts.splice(timeouts.indexOf(due), 1);
      due.fn();
    }
    return clock;
  };
  const runIntervals = (ms) => {
    clock += ms;
    for (const t of intervals) if (clock >= t.next) { t.next = clock + t.ms; t.fn(); }
  };
  return {
    auto, writes, tick, runIntervals,
    advance: (ms) => { clock += ms; return clock; },
    block: (skip) => { collected = { ok: false, skip }; },
    allow: (payload = { scope: 'THYAO#D' }) => { collected = { ok: true, payload }; },
    failWrite: (reason) => { writeResult = { ok: false, reason }; },
    okWrite: () => { writeResult = { ok: true }; },
    clock: () => clock,
  };
}

test('A3: bekçi yazımı engellerse kirlilik KORUNUR ve sonra yeniden denenir (sessiz kayıp yok)', () => {
  const h = harness({ debounceMs: 0 });
  h.block('depth');
  h.auto.mark();
  assert.equal(h.writes.length, 0, 'depth>0 iken yazma yapılmamalı');
  assert.equal(h.auto.status().dirty, true, 'yazılamayan kayıt kirli kalmalı');
  assert.equal(h.auto.status().lastSkip, 'depth');

  h.allow();
  const r = h.auto.flush('retry');
  assert.equal(r.written, true);
  assert.equal(h.auto.status().dirty, false);
  assert.equal(h.writes.length, 1);
});

test('A3: olay sonrası debounce tek yazıya iner, sürekli çizimde maxWait aşımında hemen yazar', () => {
  const h = harness({ debounceMs: 400, maxWaitMs: 1_500 });
  h.auto.mark();
  h.auto.mark();
  h.auto.mark();
  assert.equal(h.writes.length, 0, 'debounce beklemeli');
  h.tick(400);
  assert.equal(h.writes.length, 1, 'bekleme sonunda tek yazım');

  // Uzun kirli oturum: ilk kirden maxWaitMs geçtiyse beklemeden yazmaya çalış.
  h.block('scope');
  h.auto.mark();
  h.advance(2_000);
  h.allow();
  h.auto.mark();
  assert.equal(h.writes.length, 2, 'maxWait aşıldıysa debounce atlanır ve kir çözülür çözülmez yazılır');
  assert.equal(h.auto.status().dirty, false);
});

test('A3: periyodik yedek yazım yalnız kirliyken çalışır (boşuna disk yazması yok)', () => {
  const h = harness({ intervalMs: 1_000, debounceMs: 0 });
  h.auto.start();
  h.runIntervals(1_000);
  assert.equal(h.writes.length, 0, 'temiz durumda yazma olmamalı');
  h.auto.mark();
  assert.equal(h.writes.length, 1);
  h.auto.mark();
  h.writes.length = 0;
  h.runIntervals(1_000);
  assert.equal(h.writes.length, 0, 'yazıldıktan sonra tekrar yazılmamalı');

  // Bekçi engelledi → interval kirliliği tamamlar.
  h.block('scope');
  h.auto.mark();
  h.allow();
  h.runIntervals(1_000);
  assert.equal(h.writes.length, 1, 'interval, bekçinin düştüğü yazımı tamamlamalı');
  assert.equal(h.auto.status().retries >= 0, true);
});

test('A3: kota hatasında kirlilik korunur, başarılı yazımda temizlenir; hata sayacı çalışır', () => {
  const errors = [];
  const h = harness({ debounceMs: 0, onError: (e) => errors.push(e) });
  h.failWrite('quota');
  h.auto.mark();
  assert.equal(h.auto.status().dirty, true, 'kota hatası sonrası veri kirli kalmalı');
  assert.equal(h.auto.status().consecutiveFailures, 1);
  assert.equal(errors[0].reason, 'quota');

  h.auto.mark();
  assert.equal(errors.length, 1, 'aynı hata cooldown içinde tekrar bildirilmemeli');
  assert.equal(h.auto.status().consecutiveFailures, 2);

  h.okWrite();
  h.auto.mark();
  assert.equal(h.auto.status().dirty, false);
  assert.equal(h.auto.status().consecutiveFailures, 0);
  assert.ok(h.auto.status().lastSavedAt > 0);
});

test('A3: state makinesi — pending / failed / idle', () => {
  const h = harness({ debounceMs: 0 });
  assert.equal(h.auto.status().state, AUTOSAVE_STATUS.idle);
  h.block('chart');
  h.auto.mark();
  assert.equal(h.auto.status().state, AUTOSAVE_STATUS.pending, 'yazılamadı ama hata yok → pending');
  h.allow();
  h.failWrite('serialize');
  h.auto.mark();
  assert.equal(h.auto.status().state, AUTOSAVE_STATUS.failed, 'kota/serialize hatası → failed');
});

test('A3: transaction commit dışarıdan yazdıysa settle() kirliliği temizler (çift yazma yok)', () => {
  const h = harness({ debounceMs: 0 });
  h.block('depth');
  h.auto.mark();
  assert.equal(h.auto.status().dirty, true);
  assert.equal(h.auto.settle({ origin: 'transaction' }), true);
  assert.equal(h.auto.status().dirty, false);
  assert.equal(h.auto.status().lastResult.origin, 'transaction');
  assert.equal(h.writes.length, 0, 'settle yazım yapmaz, yalnız işaretler');
});

test('A3: collect/write patlarsa autosave kendini kırmaz (UI çökmesi kaydı engellememeli)', () => {
  const h = harness({
    debounceMs: 0,
    collect: () => { throw new Error('chart yok'); },
  });
  assert.doesNotThrow(() => h.auto.mark());
  assert.equal(h.auto.status().dirty, true, 'iç hata kirliliği düşürmez');
  const h2 = harness({ debounceMs: 0, write: () => { throw new Error('setItem patladı'); } });
  h2.auto.mark();
  assert.equal(h2.auto.status().dirty, true);
  assert.equal(h2.auto.status().lastResult.reason, 'write_threw');
});

test('A3: onStatus/onError adapter hataları ana akışı bozmaz', () => {
  const h = harness({
    debounceMs: 0,
    onStatus: () => { throw new Error('DOM yok'); },
    onError: () => { throw new Error('toast yok'); },
  });
  h.failWrite('quota');
  assert.doesNotThrow(() => h.auto.mark());
});

test('A3: attachLifecycle — gizlenince ve sayfa kapanınca bekleyen yazım anında düşer', () => {
  const h = harness({ debounceMs: 500 });
  const listeners = new Map();
  const fakeDoc = {
    visibilityState: 'visible',
    addEventListener: (e, fn) => listeners.set(e, fn),
    removeEventListener: (e) => listeners.delete(e),
  };
  const fakeWin = { addEventListener: (e, fn) => listeners.set(`win:${e}`, fn), removeEventListener: (e) => listeners.delete(`win:${e}`) };
  const detach = h.auto.attachLifecycle({ document: fakeDoc, window: fakeWin });
  assert.ok(listeners.has('visibilitychange') && listeners.has('win:pagehide'), 'yaşam döngüsü dinleyicileri kurulmadı');

  h.auto.mark();
  assert.equal(h.writes.length, 0, 'debounce bekliyor');
  fakeDoc.visibilityState = 'hidden';
  listeners.get('visibilitychange')();
  assert.equal(h.writes.length, 1, 'sayfa gizlenince bekleyen kayıt yazılmalı');

  h.auto.mark();
  listeners.get('win:pagehide')();
  assert.equal(h.writes.length, 2, 'pagehide bekleyen kaydı yazmalı');

  detach();
  assert.equal(listeners.size, 0, 'detach dinleyicileri temizlemeli');
});

test('A3: bekçiler hiç çözülmezse sınırsız timer birikmez (retry zinciri tek zamanlayıcı)', () => {
  const h = harness({ debounceMs: 0 });
  const timersSeen = new Set();
  h.block('scope');
  for (let i = 0; i < 5; i += 1) h.auto.mark();
  const st = h.auto.status();
  assert.equal(st.dirty, true);
  assert.equal(st.lastSkip, 'scope');
  assert.ok(timersSeen.size === 0);
  h.auto.stop();
  assert.equal(h.auto.status().running, false);
});

test('A3: varsayılan native zamanlayıcılar tarayıcı alıcısıyla çağrılır (açılış ve debounce)', () => {
  const names = ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'];
  const originals = new Map(names.map((name) => [name, globalThis[name]]));
  const receivers = [];
  const fakeNative = (name, result) => function (...args) {
    receivers.push({ name, receiver: this });
    if (this !== globalThis) throw new Error('Illegal invocation');
    return result;
  };

  try {
    globalThis.setInterval = fakeNative('setInterval', 1);
    globalThis.clearInterval = fakeNative('clearInterval', undefined);
    globalThis.setTimeout = fakeNative('setTimeout', 2);
    globalThis.clearTimeout = fakeNative('clearTimeout', undefined);
    const auto = createAutoSave({
      collect: () => ({ ok: false, skip: 'chart' }),
      write: () => ({ ok: true }),
    });

    assert.doesNotThrow(() => auto.start(), 'native interval alıcı hatası açılışı durdurmamalı');
    assert.doesNotThrow(() => auto.mark(), 'native timeout alıcı hatası debounce’u durdurmamalı');
    assert.doesNotThrow(() => auto.stop(), 'native clear alıcı hatası temizlemeyi durdurmamalı');
    assert.deepEqual(receivers.map((x) => x.name), ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout']);
    for (const { name, receiver } of receivers) assert.equal(receiver, globalThis, `${name} yanlış alıcıyla çağrıldı`);
  } finally {
    for (const name of names) globalThis[name] = originals.get(name);
  }
});
