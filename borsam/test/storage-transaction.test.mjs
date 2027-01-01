import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  captureStorage, restoreStorageSnapshot, storageFailureError, writeStorageBatch,
} from '../src/storage-transaction.js';
import { setStorageFailureListener } from '../src/ui-helpers.js';

function box({ failKey = null, failRestore = false } = {}) {
  const values = new Map([
    ['borsam.watch', '["BIST:THYAO"]'],
    ['borsam.alerts', '[{"id":"old"}]'],
  ]);
  let writes = 0;
  return {
    values,
    get writes() { return writes; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) {
      writes += 1;
      if (key === failKey) {
        const error = Object.assign(new Error('quota'), { name: 'QuotaExceededError', code: 22 });
        throw error;
      }
      values.set(key, String(value));
    },
    removeItem(key) {
      if (key === failKey && failRestore) throw new Error('restore failed');
      values.delete(key);
    },
  };
}

test('batch yazar ve önceki ham kayıt snapshot’u geri yükler', () => {
  const storage = box();
  const before = captureStorage(['watch', 'alerts', 'recent'], storage);
  assert.equal(before.ok, true);
  const result = writeStorageBatch([['watch', ['FX:USDTRY']], ['recent', ['BIST:GARAN']]], { storage });
  assert.equal(result.ok, true);
  assert.equal(storage.getItem('borsam.watch'), '["FX:USDTRY"]');
  assert.equal(storage.getItem('borsam.recent'), '["BIST:GARAN"]');
  assert.equal(restoreStorageSnapshot(before, { storage }).ok, true);
  assert.equal(storage.getItem('borsam.watch'), '["BIST:THYAO"]');
  assert.equal(storage.getItem('borsam.recent'), null);
});

test('ikinci anahtar kota hatasında ilk anahtarın yeni değeri geri alınır', () => {
  const storage = box({ failKey: 'borsam.recent' });
  const result = writeStorageBatch([
    ['watch', ['FX:USDTRY']], ['recent', ['BIST:GARAN']],
  ], { storage });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'quota');
  assert.equal(result.rollback.ok, true);
  assert.equal(storage.getItem('borsam.watch'), '["BIST:THYAO"]');
  assert.equal(storage.getItem('borsam.recent'), null);
  assert.match(storageFailureError(result).message, /yerel depolamaya/i);
});

test('serialization başarısızlığında hiçbir yazım yapılmaz', () => {
  const storage = box();
  const cyclic = {}; cyclic.self = cyclic;
  const result = writeStorageBatch([['watch', cyclic]], { storage });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'serialize');
  assert.equal(storage.writes, 0);
});

test('geri alma da başarısızsa incomplete açıkça döner', () => {
  const storage = box({ failKey: 'borsam.recent', failRestore: true });
  const result = writeStorageBatch([
    ['watch', ['FX:USDTRY']], ['recent', ['BIST:GARAN']],
  ], { storage });
  assert.equal(result.ok, false);
  assert.equal(result.rollbackIncomplete, true);
  assert.equal(result.rollback.ok, false);
  assert.equal(storageFailureError(result).code, 'storage_rollback_incomplete');
});

test('depollama dinleyicisi batch hatasını görür ama kendi hatası akışı bozmaz', () => {
  const storage = box({ failKey: 'borsam.recent' });
  const seen = [];
  setStorageFailureListener((event) => { seen.push(event); throw new Error('listener'); });
  try {
    const result = writeStorageBatch([['recent', ['BIST:GARAN']]], { storage });
    assert.equal(result.ok, false);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].detail.key, 'borsam.recent');
  } finally { setStorageFailureListener(null); }
});
