import { test } from 'node:test';
import assert from 'node:assert/strict';
import { userBlobError } from '../src/user-state.js';

test('kullanıcı yedeği nesne olmalıdır ve gizli alan içeremez', () => {
  assert.equal(userBlobError({ v: 1, watch: ['BIST:THYAO'], alerts: [], settings: { theme: 'dark' } }), null);
  assert.match(userBlobError([]), /nesne gerekli/);
  assert.match(userBlobError(null), /nesne gerekli/);
  assert.match(userBlobError({ settings: { apiKey: 'secret' } }), /token, anahtar/);
  assert.match(userBlobError({ nested: [{ mcpToken: 'secret' }] }), /token, anahtar/);
  assert.match(userBlobError({ settings: { authorization: 'Bearer secret' } }), /token, anahtar/);
});
