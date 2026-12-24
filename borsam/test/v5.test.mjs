import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from '../src/commands.js';
import { bigMoves } from '../src/alerts.js';

test('toplu özet komutu', () => {
  for (const t of ['toplu özet', 'takip listemi özetle', 'hepsini özetle']) {
    const r = parse(t);
    assert.equal(r.actions[0].type, 'bulk_summary', t);
    assert.equal(r.ask, true, t);
  }
  assert.notEqual(parse('toplu').actions[0]?.type, 'bulk_summary');
});

test('hızlı hareket algılama: eşik + soğuma süresi', () => {
  const prev = { 'FX:USDTRY': { price: 50, change: 0.2 } };
  const curr = { 'FX:USDTRY': { price: 52, change: 2.6 } };
  const m = bigMoves(prev, curr, { now: 100000 });
  assert.equal(m.length, 1); assert.equal(m[0].assetId, 'FX:USDTRY');
  assert.ok(Math.abs(m[0].delta - 2.4) < 1e-9);
  // aynı anda tekrar: soğuma içinde bildirim yok
  assert.equal(bigMoves(prev, curr, { now: 100000, lastNotified: { 'FX:USDTRY': 99000 } }).length, 0);
  // eşik altı hareket yok
  assert.equal(bigMoves(prev, { 'FX:USDTRY': { price: 51, change: 1.0 } }, { now: 100000 }).length, 0);
  // önceki ölçüm yoksa yok
  assert.equal(bigMoves({}, curr, { now: 100000 }).length, 0);
});

test('tuş denetimi (statik): main.js\'in aradığı her kimlik index.html\'de var, her düğmede ad var', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const wanted = new Set([...js.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]));
  // sheet altındaki dinamik oluşturulanlar hariç tutulur (file/imgthumb gibi sabitler html'de olmalı)
  const dynamic = new Set([...js.matchAll(/id:\s*'([a-z0-9-]+)'/g)].map((m) => m[1]));
  const missing = [...wanted].filter((id) => !htmlIds.has(id) && !dynamic.has(id));
  assert.deepEqual(missing, [], `eksik kimlikler: ${missing.join(', ')}`);
  const buttons = html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? [];
  assert.ok(buttons.length >= 10, `düğme sayısı ${buttons.length}`);
  for (const b of buttons) {
    const labeled = /aria-label="[^"]+"/.test(b) || /<button[^>]*>\s*[A-Za-zÇçĞğİıÖöŞşÜü]/.test(b) || b.includes('<svg');
    assert.ok(labeled, `etiketsiz düğme: ${b.slice(0, 90)}`);
  }
});
