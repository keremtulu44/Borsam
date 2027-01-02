// 02.01.2027 kontrast denetimi: iki temada metin tokenları ve dolgu üstü metin WCAG AA (4.5:1) eşiğini geçer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const block = (selector) => {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `blok bulunamadı: ${selector}`);
  return css.slice(start, css.indexOf('}', start));
};
const vars = (b) => Object.fromEntries([...b.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));
const DARK = vars(block(':root {'));
const LIGHT = vars(block(':root[data-theme="light"] {'));

const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

for (const [name, T] of [['koyu', DARK], ['açık', LIGHT]]) {
  test(`${name} tema: metin tokenları yüzeylerde 4.5:1 geçer`, () => {
    for (const text of ['text', 'text-2', 'mute', 'up', 'down', 'accent', 'ai']) {
      for (const surface of ['bg', 'surface', 'surface-2', 'surface-3']) {
        const r = ratio(T[text], T[surface]);
        assert.ok(r >= 4.5, `--${text} / --${surface} = ${r.toFixed(2)}`);
      }
    }
  });
  test(`${name} tema: --down dolgusu üstündeki metin (--on-down) 4.5:1 geçer`, () => {
    const r = ratio(T['on-down'], T.down);
    assert.ok(r >= 4.5, `--on-down / --down = ${r.toFixed(2)}`);
  });
}

test('chip metni opaklıkla soluklaştırılmaz (kontrast kaybı önlenir)', () => {
  assert.equal(/\.chip\s*\{[^}]*opacity:\s*0\.[0-6]/.test(css), false);
});
