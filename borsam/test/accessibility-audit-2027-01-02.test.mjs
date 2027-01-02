// Erişilebilirlik denetimi: dil, yakınlaştırma, görsel alt metni, düğme/alan etiketleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('sayfa dili Türkçe tanımlı', () => {
  assert.match(html, /<html[^>]*lang="tr"/);
});

test('viewport yakınlaştırmayı engellemiyor (WCAG 1.4.4)', () => {
  const vp = html.match(/<meta name="viewport"[^>]*>/)?.[0] ?? '';
  assert.ok(vp, 'viewport meta yok');
  assert.doesNotMatch(vp, /maximum-scale\s*=\s*1\b/);
  assert.doesNotMatch(vp, /user-scalable\s*=\s*no/);
});

test('her görsel alt metne sahip', () => {
  const imgs = html.match(/<img[^>]*>/g) ?? [];
  for (const img of imgs) assert.match(img, /\salt=/, img);
});

test('her düğmenin görünür adı veya aria/title etiketi var', () => {
  const buttons = [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.ok(buttons.length > 0);
  for (const [, attrs, inner] of buttons) {
    const text = inner.replace(/<[^>]+>/g, '').trim();
    const named = text || /aria-label|aria-labelledby|title=/.test(attrs);
    assert.ok(named, `etiketsiz düğme: ${inner.slice(0, 60)}`);
  }
});
