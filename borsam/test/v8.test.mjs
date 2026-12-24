import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  pickModel, modelLabel, DEPTHS, compactContext, buildAskBody, buildChatBody,
  probePreviewStatus, isProxyKnownOff, resetProxyState,
} from '../src/ai.js';
import { facts } from '../src/analysis.js';
import { scorecard } from '../src/scorecard.js';

function synthBars(n = 240, step = 0.6, start = 100) {
  const out = [];
  let p = start;
  const baseT = Date.UTC(2026, 0, 1);
  for (let i = 0; i < n; i++) {
    const wave = Math.sin(i * 0.25) * 1.4;
    const open = p;
    const close = Math.max(1, open + step + wave * 0.35);
    const high = Math.max(open, close) + 1.1;
    const low = Math.min(open, close) - 0.9;
    out.push({
      time: baseT + i * 86_400_000,
      open: +open.toFixed(2),
      high: +high.toFixed(2),
      low: +low.toFixed(2),
      close: +close.toFixed(2),
      volume: 1000 + (i % 7) * 120,
    });
    p = close;
  }
  return out;
}

test('pickModel: analiz ve çizim istekleri derin modele gider, yalnız basit selam/tanım fast alır', () => {
  assert.equal(pickModel('merhaba'), 'fast');
  assert.equal(pickModel('selam nasılsın'), 'fast');
  assert.equal(pickModel('RSI nedir?'), 'fast');
  assert.equal(pickModel('destek ne demek'), 'fast');

  // Görsel / çizim / haber / kod / derin analiz -> ASLA fast değil
  assert.equal(pickModel('THYAO analiz et'), 'deep');
  assert.equal(pickModel('bu hisse alınır mı?'), 'deep');
  assert.equal(pickModel('çoklu zaman dilimini yorumla'), 'deep');
  assert.equal(pickModel('bana göre en kritik bölgeleri çiz'), 'deep');
  assert.equal(pickModel('grafiği incele', 'auto', { hasImage: true }), 'vision');
  assert.equal(pickModel('RSI 30 altına inince ok koyan indikatör yaz'), 'code');
  assert.equal(pickModel('THYAO haberleri ve son gelişmeler'), 'web');
  assert.equal(pickModel('ASELS ile GARAN karşılaştır'), 'deep');
  assert.equal(pickModel('EMA nedir ve nasıl çalışır, örnek stratejiyle açıkla'), 'deep');
});

test('DEPTHS, modelLabel ve buildAskBody/buildChatBody: derinlik katmanları net ayrılır', () => {
  assert.deepEqual(DEPTHS.map(([id]) => id), ['balanced', 'deep', 'pro']);

  assert.equal(modelLabel('fast'), 'Hızlı');
  assert.equal(modelLabel('deep'), 'Derin analiz');
  assert.equal(modelLabel('code'), 'İndikatör yazma');
  assert.equal(modelLabel('vision'), 'Görsel okuma');

  const bBal = buildAskBody({ model: 'deep', text: 'THYAO analiz', depth: 'balanced' });
  const bDeep = buildAskBody({ model: 'deep', text: 'THYAO analiz', depth: 'deep' });
  const bPro = buildAskBody({ model: 'deep', text: 'THYAO analiz', depth: 'pro' });
  assert.notEqual(bBal.system, bPro.system);
  assert.notEqual(bDeep.system, bPro.system);
  assert.ok(/kurumsal/i.test(bPro.system));

  const cPro = buildChatBody({ model: 'auto', text: 'THYAO analiz', depth: 'pro', context: { varlik: 'THYAO', bos: null } });
  assert.equal(cPro.model, 'fleet');
  assert.ok(/kurumsal/i.test(cPro.messages[0].content));
  assert.ok(!cPro.messages[0].content.includes('"bos"'));
});

test('compactContext: null ve boş dizileri temizler, anlamlı metrikleri korur', () => {
  const raw = {
    varlik: 'THYAO',
    fiyat: 339,
    bos: null,
    tanimsiz: undefined,
    diziBos: [],
    ic: { rsi: 64, yok: null, dolu: [1, 2, null] },
    metin: 'örnek',
  };
  const out = compactContext(raw);
  assert.equal(out.varlik, 'THYAO');
  assert.equal(out.fiyat, 339);
  assert.equal('bos' in out, false);
  assert.equal('tanimsiz' in out, false);
  assert.equal('diziBos' in out, false);
  assert.deepEqual(out.ic, { rsi: 64, dolu: [1, 2] });
  assert.equal(out.metin, 'örnek');
});

test('probePreviewStatus: configured:false sonucunu önbelleğe alır, resetProxyState temizler', async () => {
  resetProxyState();
  assert.equal(isProxyKnownOff(), false);
  const ok = await probePreviewStatus({
    fetchImpl: async () => new Response(JSON.stringify({ configured: false }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  });
  assert.equal(ok, false);
  assert.equal(isProxyKnownOff(), true);

  resetProxyState();
  assert.equal(isProxyKnownOff(), false);
  const ok2 = await probePreviewStatus({
    fetchImpl: async () => new Response(JSON.stringify({ configured: true }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  });
  assert.equal(ok2, true);
  assert.equal(isProxyKnownOff(), false);
});

test('facts zenginleştirmeleri: EMA, Bollinger rejimi, sonMumlar, bölge uzaklık % ve aralık konumu', () => {
  const bs = synthBars(240, 0.55, 100);
  const f = facts(bs);
  assert.ok(f);
  assert.ok(f.ema && typeof f.ema.ema20 === 'number' && typeof f.ema.ema50 === 'number');
  assert.ok(f.ortalamaMesafeYuzde && typeof f.ortalamaMesafeYuzde.mum20 === 'number');
  assert.ok(f.bollinger && typeof f.bollinger.konum === 'number' && typeof f.bollinger.durum === 'string' && typeof f.bollinger.rejim === 'string');
  assert.ok(Array.isArray(f.sonMumlar) && f.sonMumlar.length === 6);
  assert.ok(f.aralik && typeof f.aralik.konumYuzde === 'number' && typeof f.aralik.zirvedenYuzde === 'number');
  assert.ok(Array.isArray(f.bolgeler));
  for (const z of f.bolgeler) {
    assert.equal(typeof z.uzaklikYuzde, 'number');
  }
});

test('scorecard alanları: tone, max ve açıklayıcı Trend ortalama özeti', () => {
  const up = scorecard(synthBars(240, 0.7, 100));
  const dn = scorecard(synthBars(240, -0.32, 260));
  assert.ok(up && dn);
  assert.equal(up.tone, 'up');
  assert.equal(dn.tone, 'down');
  assert.ok(up.score > dn.score);
  for (const p of up.parts) {
    assert.ok(typeof p.max === 'number' && p.max > 0);
    assert.ok(typeof p.note === 'string' && p.note.length > 0);
  }
  assert.match(up.parts[0].note, /ort\. (üstünde|altında)/);
});

test('arayüz ve sunucu sözleşmesi: sheet-foot dışarıda, /ai/status tanımlı', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  assert.ok(html.includes('id="t-score"'));
  assert.ok(html.includes('id="sheet-foot"'));
  assert.ok(html.indexOf('id="sheet-foot"') > html.indexOf('id="sheet-body"'));
  assert.ok(html.includes('id="btn-chat-clear"'));
  assert.ok(html.includes('placeholder="Sor veya çizdir…"'));

  const srv = fs.readFileSync('server.mjs', 'utf8');
  assert.ok(srv.includes("'/ai/status'"));
  assert.ok(srv.includes('configured: Boolean(AI_BASE)'));
});
