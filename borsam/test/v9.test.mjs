import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { apiModeOf, buildChatBody, buildAskBody } from '../src/ai.js';
import { MAX_IMAGE_BASE64_BYTES, estimateBase64Bytes } from '../src/vision.js';
import { bistStatus } from '../src/market-status.js';
import { extractJson, isSimpleChatQuery, fallbackPlan, normalizePlan, validateSketchItems, orchestrate } from '../src/orchestrator.js';
import { AutoDraw } from '../src/draw.js';

const bars = (n = 80, base = 100) => Array.from({ length: n }, (_, i) => {
  const wave = Math.sin(i / 5) * 4 + i * 0.15;
  const close = base + wave;
  return {
    time: 1_700_000_000_000 + i * 86_400_000,
    open: close - 0.6,
    high: close + 2.2,
    low: close - 2.1,
    close,
    volume: 100_000 + i * 1000,
  };
});

test('apiModeOf defaults to chat and allows ask fallback', () => {
  assert.equal(apiModeOf({}), 'chat');
  assert.equal(apiModeOf({ apiMode: 'chat' }), 'chat');
  assert.equal(apiModeOf({ apiMode: 'ask' }), 'ask');
});

test('buildChatBody and buildAskBody support systemOverride and stream:false', () => {
  const c = buildChatBody({
    model: 'vision',
    text: 'Grafiği incele',
    context: { hisse: 'THYAO' },
    images: ['data:image/jpeg;base64,ABCD'],
    systemOverride: 'OZEL_SISTEM',
  });
  assert.equal(c.stream, false);
  assert.equal(c.model, 'vision');
  assert.equal(c.messages[0].content, 'OZEL_SISTEM');
  assert.ok(Array.isArray(c.messages.at(-1).content));
  assert.equal(c.messages.at(-1).content[1].type, 'image_url');

  const a = buildAskBody({ model: 'deep', text: 'Özet', context: { hisse: 'THYAO' }, systemOverride: 'ASK_SYS' });
  assert.match(a.system, /^ASK_SYS/);
});

test('vision payload limit stays strictly under 4 MiB after base64 encoding', () => {
  assert.ok(MAX_IMAGE_BASE64_BYTES < 4 * 1024 * 1024);
  assert.ok(MAX_IMAGE_BASE64_BYTES <= 2_800_000);
  const sample = 'data:image/jpeg;base64,' + 'A'.repeat(1024);
  assert.equal(estimateBase64Bytes(sample), 1024);
  assert.equal(estimateBase64Bytes(''), 0);
});

test('bistStatus handles open, pre-open, closed, and weekend accurately (Europe/Istanbul)', () => {
  // Çarşamba 11:30 TRT = 08:30 UTC
  assert.equal(bistStatus(new Date('2026-12-23T08:30:00Z')).open, true);
  assert.equal(bistStatus(new Date('2026-12-23T08:30:00Z')).label, 'BIST Açık');
  // Çarşamba 09:45 TRT = 06:45 UTC
  assert.equal(bistStatus(new Date('2026-12-23T06:45:00Z')).label, 'Açılış öncesi');
  // Çarşamba 19:00 TRT = 16:00 UTC
  assert.equal(bistStatus(new Date('2026-12-23T16:00:00Z')).open, false);
  // Cumartesi 12:00 TRT = 09:00 UTC
  assert.equal(bistStatus(new Date('2026-12-26T09:00:00Z')).open, false);
  assert.equal(bistStatus(new Date('2026-12-26T09:00:00Z')).detail, 'Hafta sonu');
});

test('orchestrator JSON extraction, bypass detection, and plan normalization', () => {
  assert.deepEqual(extractJson('```json\n{"needVision":true}\n```'), { needVision: true });
  assert.deepEqual(extractJson('Ön yazı {"ok":1} son yazı'), { ok: 1 });
  assert.equal(extractJson('geçersiz metin'), null);

  assert.equal(isSimpleChatQuery('Merhaba'), true);
  assert.equal(isSimpleChatQuery('RSI nedir'), true);
  assert.equal(isSimpleChatQuery('THYAO grafik analizi'), false);
  assert.equal(isSimpleChatQuery('merhaba', { hasImage: true }), false);

  const webPlan = fallbackPlan('THYAO son haber ve KAP bildirimi');
  assert.equal(webPlan.needWeb, true);
  const codePlan = fallbackPlan('RSI 30 altı indikatör kodu yaz');
  assert.equal(codePlan.needCode, true);
  assert.equal(codePlan.needVision, false);
  const norm = normalizePlan({ needDraw: false, focus: 'Direnç' }, 'THYAO grafik analizi');
  assert.equal(norm.needDraw, false);
  assert.equal(norm.focus, 'Direnç');
});

test('validateSketchItems filters invalid anchors, duplicates, and SON scenarios', () => {
  const valid = validateSketchItems([
    { kind: 'zone', points: ['P1', 'P2'], tone: 'up', label: 'Destek' },
    { kind: 'zone', points: ['P1', 'P2'], tone: 'up', label: 'Tekrar' }, // duplicate
    { kind: 'line', from: 'P1', to: 'P99', tone: 'down', label: 'Geçersiz' }, // bad anchor
    { kind: 'scenario', to: 'SON', tone: 'up', label: 'Hatalı' }, // SON disallowed
    { kind: 'scenario', to: 'P4', tone: 'up', label: 'Hedef' },
    { kind: 'bogus', points: ['P1'] },
  ], ['P1', 'P2', 'P3', 'P4', 'SON']);
  assert.equal(valid.length, 2);
  assert.equal(valid[0].kind, 'zone');
  assert.equal(valid[1].kind, 'scenario');
});

test('orchestrate runs fast -> parallel vision+deep -> critique -> draw BEFORE summary', async () => {
  const calls = [];
  const events = [];
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ model: body.model, hasImg: JSON.stringify(body).includes('image_url') });
    let content = '';
    if (body.model === 'fast') {
      content = '{"needMtf":true,"needVision":true,"needWeb":false,"needCode":false,"needDraw":true,"drawMode":"sketch","focus":"Kırılım testi"}';
    } else if (body.model === 'vision') {
      content = '- Grafikte yükselen kanal ve alt bantta fitil reddi görülüyor.';
    } else if (String(body.messages?.[0]?.content).includes('kıdemli bir teknik analiz')) {
      content = 'Taslak: Trend yukarı, RSI 58.';
    } else {
      content = '**Net Görüş**\nYükseliş eğilimi sürüyor.\n```json\n{"actions":[{"type":"sketch","items":[{"kind":"zone","points":["P1"],"tone":"up","label":"Ana destek"},{"kind":"scenario","to":"P3","tone":"up","label":"Hedef"}]}]}\n```';
    }
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const res = await orchestrate({
    settings: { url: 'https://mock.ai', key: 'k', apiMode: 'chat' },
    text: 'THYAO grafik analizi',
    context: { varlik: 'THYAO', zamanDilimi: 'Günlük', fiyat: 330 },
    points: [
      { id: 'P1', kind: 'low', price: 310 },
      { id: 'P2', kind: 'high', price: 340 },
      { id: 'P3', kind: 'high', price: 355 },
      { id: 'SON', kind: 'close', price: 330 },
    ],
    fetchImpl: mockFetch,
    getSnapshot: async () => 'data:image/jpeg;base64,' + 'A'.repeat(256),
    ensureMtf: async () => [{ dilim: 'Günlük', yon: 'yukarı', rsi: 58 }],
    onStep: (s) => events.push(s.phase),
    executeActions: async (acts) => {
      events.push(`drawn:${acts[0].items.length}`);
      return '2 çizim eklendi';
    },
  });

  assert.equal(res.aborted, false);
  assert.ok(calls.some((c) => c.model === 'fast'));
  assert.ok(calls.some((c) => c.model === 'vision' && c.hasImg));
  assert.equal(calls.filter((c) => c.model === 'deep').length, 2);
  assert.equal(res.drawnReport, '2 çizim eklendi');
  assert.ok(events.indexOf('drawn:2') > events.indexOf('synth'));
  assert.match(res.text, /Yükseliş eğilimi/);
  assert.equal(res.actions.length, 0);
});

test('AutoDraw.runAnimated drags box live and rolls back cleanly on abort', async () => {
  const store = [];
  const updates = [];
  let seq = 1;
  const fakeChart = () => ({
    drawings: {
      all: () => store,
      add: (type, payload) => { const d = { id: `d${seq++}`, type, ...payload }; store.push(d); return d; },
      update: (id, patch) => { updates.push({ id, patch }); },
      removeMany: (ids) => {
        const rm = new Set(ids);
        for (let i = store.length - 1; i >= 0; i--) if (rm.has(store[i].id)) store.splice(i, 1);
      },
    },
    getVisibleRange: () => null,
  });
  const ad = new AutoDraw(fakeChart);
  const fakeCursor = {
    scan: async () => {},
    moveTo: async () => true,
    dragShape: async (_a, _b, _bars, { onProgress }) => { onProgress?.(0.5); onProgress?.(1); return true; },
  };
  await ad.runAnimated('destek', bars(120, 100), fakeCursor);
  assert.ok(store.length > 0);
  assert.ok(updates.length > 0);

  // İptal (rollback) testi
  const ac = new AbortController();
  ac.abort();
  const prevLen = store.length;
  const msg = await ad.runAnimated('trend', bars(120, 100), fakeCursor, { signal: ac.signal });
  assert.equal(msg, 'Çizim durduruldu.');
  assert.equal(store.length, prevLen);
});

test('v5 HTML, CSS, and main.js structural contracts (Hub-First, #bnav, no curAsset bug)', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

  for (const id of ['view-home', 'view-markets', 'view-ai', 'view-chart', 'bnav', 'mbar', 'bist-pill', 'home-pulse', 'home-watch']) {
    assert.ok(html.includes(`id="${id}"`), `Eksik id: ${id}`);
  }
  assert.ok(html.includes('class="bnav-ai-orb"'));
  assert.match(css, /\.vela-mobilebar[^}]*display:\s*none\s*!important/);
  assert.ok(!main.includes('curAsset('), 'Eski curAsset hatası kalmış!');
  assert.ok(!main.includes('TF_TR['), 'Eski TF_TR hatası kalmış!');
  assert.ok(!main.includes('chart().timeframe()'), 'Eski chart().timeframe() hatası kalmış!');
  assert.ok(main.includes("goView('home')"));
  assert.ok(main.includes("apiMode: loadedSettings?.apiMode === 'ask' ? 'ask' : 'chat'"));
});
