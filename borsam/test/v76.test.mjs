// Borsam v7.6.0 (uygulama) — izin kümeleri + measure/highlight sketch + ajan kalıcılığı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isMethodAllowed } from '../src/mcp-bridge.js';
import { normalizeSketch } from '../src/draw.js';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('v7.6 izinler: readonly yalnız okuma araçları; yeni mutasyonlar chart_alert altında', () => {
  assert.equal(isMethodAllowed('get_chart_state', {}, 'readonly'), true);
  assert.equal(isMethodAllowed('get_pine_output', {}, 'readonly'), true);
  assert.equal(isMethodAllowed('set_viewport', {}, 'readonly'), false);
  assert.equal(isMethodAllowed('manage_replay', {}, 'readonly'), false);
  assert.equal(isMethodAllowed('manage_indicators', {}, 'readonly'), false);
  assert.equal(isMethodAllowed('run_pine', {}, 'readonly'), false);
  for (const m of ['set_viewport', 'manage_replay', 'manage_indicators', 'run_pine']) {
    assert.equal(isMethodAllowed(m, {}, 'chart_alert'), true, `${m} chart_alert olmalı`);
  }
});

test('v7.6 sketch: measure + highlight normalize + eksik nokta kodu', () => {
  const bars = Array.from({ length: 220 }, (_, i) => ({
    time: 1_700_000_000_000 + i * 86_400_000, open: 100 + i * 0.2, high: 101 + i * 0.2,
    low: 99 + i * 0.2, close: 100 + i * 0.2, volume: 1000,
  }));
  const r = normalizeSketch([
    { kind: 'measure', from: { bar: 100, price: 120 }, to: { bar: 160, price: 132 }, label: 'Hareket' },
    { kind: 'highlight', fromBar: 140, toBar: 170, label: 'Bölge' },
    { kind: 'measure' },
    { kind: 'highlight' },
  ], [], bars, {});
  assert.deepEqual(r.items.map((i) => i.kind), ['measure', 'highlight']);
  assert.deepEqual(r.skipped.map((x) => x.reason), ['measure_needs_two_points', 'highlight_needs_range']);
});

test('v7.6 main.js: ajan köprü yöntemleri + rozetli kalıcılık + süpürme', () => {
  const main = read('../src/main.js');
  for (const tok of ['get_chart_state', 'set_viewport', 'manage_replay', 'manage_indicators', 'run_pine', 'get_pine_output', 'execAgentPine', 'sweepAgentPassive', 'agentIndicators', 'Ajanın Ekledikleri', 'agentPine', 'pine_busy']) {
    assert.ok(main.includes(tok), `${tok} main.js içinde yok`);
  }
});

test('Pine koşumlarında yapay 30 saniye yarışı yoktur', () => {
  const main = read('../src/main.js');
  for (const [name, method] of [['execAgentPine', 'runScript'], ['addPine', 'runIndicator']]) {
    const start = main.indexOf(`async function ${name}(`);
    assert.ok(start >= 0, `${name} bulunamadı`);
    const body = main.slice(start, main.indexOf('\n}\n', start));
    assert.ok(body.includes(`chart().${method}(code, { language: 'pine' })`), `${name} doğrudan grafik motorunu çağırmalı`);
    assert.ok(!body.includes('Promise.race'), `${name} süresiz yarışma kullanmamalı`);
    assert.ok(!body.includes('30_000'), `${name} 30 saniye sınırı içermemeli`);
  }
});

test('v7.6 draw.js: measure/highlight render kolları', () => {
  const draw = read('../src/draw.js');
  assert.ok(draw.includes("kind === 'measure'"));
  assert.ok(draw.includes("kind === 'highlight'"));
  assert.ok(draw.includes('measure_needs_two_points'));
});
