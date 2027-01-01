import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAsset as appFindAsset, normalizeAssetIds as appNormalize } from '../borsam/src/assets.js';
import { findAsset as workerFindAsset, normalizeAssetIds as workerNormalize } from '../src/lib/assets.js';

const modules = [
  ['uygulama', appFindAsset, appNormalize],
  ['worker', workerFindAsset, workerNormalize],
];

for (const [name, findAsset, normalizeAssetIds] of modules) {
  test(`${name}: açık yanlış piyasa öneki fail-closed, legacy liste canonical`, () => {
    assert.equal(findAsset('BIST:USDTRY'), null, "BIST öneki USDTRY'yi FX'e çözmemeli");
    assert.equal(findAsset('USDTRY')?.id, 'FX:USDTRY');
    assert.equal(findAsset('THYAO.IS')?.id, 'BIST:THYAO');
    assert.deepEqual(
      normalizeAssetIds(['BIST:USDTRY', 'GRAMALTIN', 'FX_USDTRY', 'THYAO', 'BIST:THYAO', 'FOO:THYAO', 'UNKNOWN']),
      ['FX:USDTRY', 'EMTIA:GRAMALTIN', 'BIST:THYAO'],
      'bilinen legacy kayıtlar onarılmalı, bilinmeyenler atılmalı ve tekrarlar temizlenmeli',
    );
    assert.deepEqual(normalizeAssetIds([{ id: 'FX:USDTRY' }, { symbol: 'USDTRY' }]), ['FX:USDTRY']);
  });
}
