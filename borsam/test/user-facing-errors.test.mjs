// Kilit testi: kullanıcıya gösterilen hata metinleri ham e.message yerine humanizeError üzerinden geçer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('main.js kullanıcıya görülen yerlerde ham e.message göstermez', () => {
  const raw = main.split('\n').filter((line) => /e\.message/.test(line) && !/^\s*\/\//.test(line));
  assert.deepEqual(raw, []);
});

test('humanizeError main.js içinde içe aktarılmış', () => {
  assert.match(main, /import \{[^}]*humanizeError[^}]*\} from '\.\/user-errors\.js'/);
});
