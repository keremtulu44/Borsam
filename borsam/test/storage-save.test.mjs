// DENETİM 2027-01-01 (A1, A2): yerel depolama hataları artık sessiz değil.
//
// A1 — Eski `save()` her hatayı `catch {}` ile yutuyordu. Capacitor WebView kotası
// dolduğunda (büyük çizim kütüphaneleri, ~10 MB) kullanıcı "çizdim, kaydoldu" sanır,
// uygulamayı kapatınca her şey gider. Artık hata sınıflandırılıyor (quota / serialize /
// unavailable), kaydedilen dinleyiciye bildiriliyor ve save() sonucu döndürüyor.
// A2 — Bozuk/uyumsuz kayıtlar (nesne, sayı, string) dizi bekleyen call-site'larda
// TypeError üretiyordu; `loadList` biçim doğrulamasıyla boş diziye düşürür.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Modül import edilmeden önce sahte localStorage kurulur (modül çağırdıkça okur).
function makeStorage({ failWith = null, store = new Map() } = {}) {
  return {
    store,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      if (failWith) throw failWith;
      store.set(k, v);
    },
    removeItem: (k) => store.delete(k),
  };
}

function withStorage(storage, fn) {
  const had = 'localStorage' in globalThis;
  const prev = had ? globalThis.localStorage : undefined;
  if (storage === null) delete globalThis.localStorage;
  else globalThis.localStorage = storage;
  return Promise.resolve(fn()).finally(() => {
    if (had) globalThis.localStorage = prev;
    else delete globalThis.localStorage;
  });
}

const quotaError = () => Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError', code: 22 });

test('A1: kota hatası yutulmaz — neden sınıflandırılır ve dinleyiciye gider', async () => {
  const { save, setStorageFailureListener, STORAGE_REASONS, classifyStorageError } = await import('../src/ui-helpers.js');
  const seen = [];
  setStorageFailureListener((event) => seen.push(event));
  try {
    await withStorage(makeStorage({ failWith: quotaError() }), () => {
      const r = save('draw.BIST:THYAO.D', { drawings: [{ id: 'x' }] });
      assert.equal(r.ok, false, 'kota aşımı save() sonucuna yansımalı');
      assert.equal(r.reason, STORAGE_REASONS.quota);
    });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].reason, 'quota');
    assert.equal(seen[0].detail.key, 'draw.BIST:THYAO.D');
    assert.equal(classifyStorageError(quotaError()), 'quota');
    assert.equal(classifyStorageError(Object.assign(new Error('x'), { name: 'NS_ERROR_DOM_QUOTA_REACHED', number: 1014 })), 'quota');
  } finally {
    setStorageFailureListener(null);
  }
});

test('A1: dairesel veri JSON.stringify patlatır — yine raporlanır, uygulama çökmez', async () => {
  const { save, setStorageFailureListener } = await import('../src/ui-helpers.js');
  const seen = [];
  setStorageFailureListener((e) => seen.push(e));
  try {
    await withStorage(makeStorage(), () => {
      const cyclic = { a: 1 };
      cyclic.self = cyclic;
      const r = save('alerts', cyclic);
      assert.equal(r.ok, false);
      assert.equal(r.reason, 'serialize');
    });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].reason, 'serialize');
  } finally {
    setStorageFailureListener(null);
  }
});

test('A1: depolama hiç yoksa (Node/test) save düşmez, load varsayılana döner', async () => {
  const { save, load, loadList } = await import('../src/ui-helpers.js');
  await withStorage(null, () => {
    assert.equal(save('watch', ['BIST:THYAO']).ok, false);
    assert.deepEqual(load('watch', ['fallback']), ['fallback']);
    assert.deepEqual(loadList('watch'), []);
  });
});

test('A1: dinleyicinin kendi hatası kaydı/uygulamayı kırmaz', async () => {
  const { save, setStorageFailureListener } = await import('../src/ui-helpers.js');
  setStorageFailureListener(() => { throw new Error('UI patladı'); });
  try {
    await withStorage(makeStorage({ failWith: quotaError() }), () => {
      assert.doesNotThrow(() => save('pine', []));
    });
  } finally {
    setStorageFailureListener(null);
  }
});

test('A1: başarılı kayıt geri uyumlu (storage’ı gerçekten yazar, okur)', async () => {
  const { save, load } = await import('../src/ui-helpers.js');
  const box = makeStorage();
  await withStorage(box, () => {
    assert.equal(save('alerts', [{ id: 'a1' }]).ok, true);
    assert.deepEqual(load('alerts', []), [{ id: 'a1' }]);
    assert.ok(box.store.has('borsam.alerts'));
  });
});

test('A2: bozuk kayıtlar TypeError değil boş dizi üretir', async () => {
  const { loadList, load } = await import('../src/ui-helpers.js');
  for (const [label, raw] of [['nesne', '{"a":1}'], ['sayı', '42'], ['metin', '"merhaba"'], ['boolean', 'true'], ['null', 'null'], ['bozuk json', '{["']]) {
    const box = makeStorage({ store: new Map([['borsam.agentPine', raw]]) });
    await withStorage(box, () => {
      assert.deepEqual(loadList('agentPine'), [], `${label} için loadList boş dizi vermeli`);
    });
  }
  const ok = makeStorage({ store: new Map([['borsam.agentPine', '[{"code":"x"}]']]) });
  await withStorage(ok, () => assert.deepEqual(loadList('agentPine'), [{ code: 'x' }]));
  // load davranışı (varsayılan koruması) bozulmadı
  const broken = makeStorage({ store: new Map([['borsam.settings', '{oops']]) });
  await withStorage(broken, () => assert.deepEqual(load('settings', { theme: 'dark' }), { theme: 'dark' }));
});
