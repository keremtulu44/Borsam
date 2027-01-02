// Borsam v8 tasarım sistemi doğrulaması: 5 skill'in ölçülebilir kontratları.
// Mobile Design · UI/UX Pro Max · Impeccable · Data Visualization · Better Motion
// Ayrıca gerçek DOM'da (happy-dom) bileşenlerin gerçek veriyi doğru boyadığını test eder.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const CSS = read('../src/styles.css');
const HTML = read('../index.html');
const MAIN = read('../src/main.js');

const themeBlock = (which) => (which === 'dark'
  ? CSS.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1]
  : CSS.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)?.[1]) ?? '';

const token = (block, name) => block.match(new RegExp(`--${name}:\\s*([^;]+)`))?.[1]?.trim();
const parseColor = (raw) => {
  if (raw?.[0] === '#') {
    const h = raw.slice(1);
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  const parts = raw?.match(/rgba?\(([^)]+)\)/)?.[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  assert.ok(parts?.length >= 3, `desteklenmeyen renk: ${raw}`);
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
};
const blend = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1,
});
const luminance = (c) => {
  const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hexOf = (raw) => (raw?.startsWith('#') ? raw : null);

let app;
const rejections = [];
before(async () => {
  const nodePerf = globalThis.performance;
  const define = (key, value) => Object.defineProperty(globalThis, key, {
    value, configurable: true, writable: true,
  });
  const html = HTML.replace(/<script[^>]*><\/script>/g, '');
  const { Window } = await import('happy-dom');
  const window = new Window({ url: 'https://borsam.test/' });
  window.document.write(html);
  define('window', window);
  define('document', window.document);
  define('navigator', window.navigator);
  define('localStorage', window.localStorage);
  define('matchMedia', window.matchMedia.bind(window));
  define('getComputedStyle', window.getComputedStyle.bind(window));
  define('performance', nodePerf);
  define('requestAnimationFrame', (cb) => setTimeout(() => cb(performance.now()), 0));
  define('cancelAnimationFrame', (id) => clearTimeout(id));
  define('fetch', async () => { throw new Error('design-test: ağ kapalı'); });
  define('Notification', undefined);
  process.on('unhandledRejection', (e) => rejections.push(e));
  await import('../src/main.js');
  await new Promise((r) => setTimeout(r, 80));
  app = globalThis.borsam;
});

/* ==========================================================================
   1) UI/UX PRO MAX — tutarlı token sistemi, WCAG AA, 4px ritmi
   ========================================================================== */
test('UI/UX Pro Max: iki tema da bütün yüzey/metin/semantik token’larını tanımlar', () => {
  const required = [
    'bg', 'surface', 'surface-2', 'surface-3', 'line', 'line-strong',
    'text', 'text-2', 'mute', 'up', 'up-soft', 'down', 'down-soft',
    'accent', 'accent-2', 'accent-soft', 'ai', 'ai-2', 'ai-soft',
    'btn-primary', 'on-primary', 'shadow', 'shadow-soft',
  ];
  for (const which of ['dark', 'light']) {
    const block = themeBlock(which);
    assert.ok(block, `${which} tema bloğu yok`);
    for (const name of required) assert.ok(token(block, name), `${which}: --${name} eksik`);
  }
  const root = themeBlock('dark');
  const spacing = ['--sp-1', '--sp-2', '--sp-3', '--sp-4', '--sp-5', '--sp-6']
    .map((k) => parseFloat(token(root, k.slice(2))));
  assert.deepEqual(spacing, [4, 8, 12, 16, 20, 24], 'spacing 4px ritminde değil');
  assert.equal(token(root, 'radius'), '8px');
  assert.equal(token(root, 'border'), 'var(--line)');
  assert.equal(token(root, 'gold'), 'var(--accent)');
});

test('UI/UX Pro Max: her iki temada metin ve rozetler WCAG AA (≥4.5:1)', () => {
  for (const which of ['dark', 'light']) {
    const block = themeBlock(which);
    const bgNames = ['bg', 'surface', 'surface-2', 'surface-3'];
    const backgrounds = bgNames.map((n) => parseColor(token(block, n)));
    for (const fg of ['text', 'text-2', 'mute', 'up', 'down', 'accent', 'accent-2', 'ai', 'ai-2']) {
      const c = parseColor(token(block, fg));
      for (let i = 0; i < bgNames.length; i++) {
        const r = contrast(c, backgrounds[i]);
        assert.ok(r >= 4.5, `${which}: --${fg}/${bgNames[i]} kontrastı ${r.toFixed(2)} < 4.5`);
      }
    }
    for (const tone of ['up', 'down']) {
      const soft = parseColor(token(block, `${tone}-soft`));
      for (let i = 0; i < 3; i++) {
        const r = contrast(parseColor(token(block, tone)), blend(soft, backgrounds[i]));
        assert.ok(r >= 4.5, `${which}: ${tone} rozeti/${bgNames[i]} ${r.toFixed(2)} < 4.5`);
      }
    }
    // CTA gradyan durakları metinle AA
    const stops = [...token(block, 'btn-primary').matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]);
    assert.equal(stops.length, 2, `${which}: CTA tek eksenli iki durak olmalı`);
    const on = parseColor(token(block, 'on-primary'));
    for (const stop of stops) {
      const r = contrast(parseColor(stop), on);
      assert.ok(r >= 4.5, `${which}: CTA ${stop}/${token(block, 'on-primary')} ${r.toFixed(2)} < 4.5`);
    }
  }
});

test('UI/UX Pro Max: tipografi hiyerarşisi ve sayısal hizalama', () => {
  assert.match(CSS, /--font-ui:\s*"IBM Plex Sans"/);
  assert.match(CSS, /--font-num:\s*"IBM Plex Mono"/);
  const small = [...CSS.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1])).filter((v) => v < 10.5);
  assert.deepEqual(small, [], `10.5px altı yazı: ${small.join(', ')}`);
  for (const sel of ['#t-price', '#t-chg', '.wrow-num', '.chg-pill', '.pc-price', '.market-stat strong']) {
    assert.match(CSS, new RegExp(`${sel.replace('.', '\\.')}[^}]*font-variant-numeric:\\s*tabular-nums`), `${sel} tabular-nums değil`);
  }
});

/* ==========================================================================
   2) IMPECCABLE — jenerik AI kalıplarının temizliği, özgün kimlik
   ========================================================================== */
test('Impeccable: jenerik AI süsleri, mor/neon palet ve dağınık sabit renkler kaldırıldı', () => {
  for (const legacy of ['#818cf8', '#a5b4fc', '#4f46e5', '#7c3aed', 'rgba(99, 102, 241', 'rgba(139, 92, 246',
    'rgba(201, 162, 75', 'rgba(16, 185, 129', 'rgba(244, 63, 94', 'linear-gradient(135deg']) {
    assert.ok(!CSS.includes(legacy), `eski/jenerik renk kaldı: ${legacy}`);
  }
  assert.ok(!HTML.includes('✦') && !MAIN.includes('✦ Analiz'), 'jenerik parıltı simgesi kaldı');
  assert.ok(!HTML.includes('Ne analiz edelim?'), 'jenerik karşılama metni kaldı');
  assert.ok(!/bnav-ai-orb[^{]*\{[^}]*border-radius:\s*50%/.test(CSS), 'eski yükseltilmiş yuvarlak orb kalmış');
  assert.ok(!CSS.includes('border-left: 2px solid var(--accent)'), 'tek kenar vurgu çubuğu geri geldi');
  assert.ok(CSS.includes('border: 1px solid var(--accent-line)'), 'enstrüman vurgu dili yok');
  assert.ok(CSS.includes('dialog::before'), 'alt pencere tutamacı yok');
  // Dekoratif gradyan yalnız CTA ve sparkline alan dolgusunda
  const gradients = [...CSS.matchAll(/(?:repeating-)?linear-gradient\([^;]+?\)(?=,|;|\s)/g)].map((m) => m[0]);
  assert.ok(gradients.every((g) => /^linear-gradient\(180deg|^repeating-linear-gradient\(to/.test(g)),
    `beklenmeyen dekoratif gradyan: ${gradients.join(' | ')}`);
});

/* ==========================================================================
   3) MOBILE DESIGN — dokunmatik hedefler, güvenli alan, dar ekran
   ========================================================================== */
test('Mobile Design: güvenli alan, tek parmak hedefleri ve dar ekran uyarlaması', () => {
  assert.match(HTML, /viewport-fit=cover/);
  assert.match(CSS, /height:\s*100dvh/);
  assert.match(CSS, /padding-left:\s*env\(safe-area-inset-left/);
  assert.match(CSS, /var\(--bottom\)/);
  assert.match(CSS, /#bnav\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*1fr\)/);
  assert.match(CSS, /\.pulse-row\s*\{[^}]*scroll-snap-type:\s*x proximity/);
  const coarse = CSS.match(/@media \(pointer: coarse\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  for (const sel of ['\\.icon, \\.mini-ic', '\\.btn \\{ min-height: var\\(--ctl-lg\\)', '\\.wrow-star', '\\.cat-pills button', '\\.radar-btn']) {
    assert.match(coarse, new RegExp(sel), `dokunmatik hedef büyütülmemiş: ${sel}`);
  }
  const narrow = CSS.match(/@media \(max-width: 400px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(CSS, /grid-template-areas: "score id num" \"\. metrics num"/, 'dar ekranda radar satırı iki satıra açılmıyor');
});

/* ==========================================================================
   4) DATA VISUALIZATION — grafik, gösterge, genişlik ve tablo disiplini
   ========================================================================== */
test('Data Visualization: sparkline çizim animasyonu, uç noktası ve alan dolgusu', () => {
  assert.match(MAIN, /createElementNS\(SVG_NS, 'circle'\)/, 'sparkline uç noktası yok');
  assert.match(MAIN, /pl\.setAttribute\('pathLength', '1'\)/, 'sparkline çizim uzunluğu yok');
  assert.match(MAIN, /pl\.setAttribute\('class', 'spark-line'\)/, 'sparkline çizim sınıfı yok');
  assert.match(CSS, /@keyframes sparkDraw/);
  assert.match(CSS, /\.spark-stop-top[^}]*stop-opacity:\s*0\.22/);
  assert.match(MAIN, /spark-ref/, 'sparkline başlangıç referans çizgisi yok');
  assert.match(MAIN, /className: 'sc-stack'/);
  assert.match(CSS, /\.sc-stack i[^}]*transition:\s*width/);
});

test('Data Visualization: yakınsak skor bandı, MTF yön kodlaması, mesafe etiketi', () => {
  assert.match(MAIN, /className: p\.pts > 0 \? 'up' : p\.pts < 0 \? 'down' : 'mid'/, 'skor katkı şeridi yön kodlaması taşımıyor');
  assert.match(CSS, /\.sc-stack i\.up/, 'pozitif katkı rengi yok');
  assert.match(CSS, /\.sc-stack i\.down/, 'negatif katkı rengi yok');
  assert.match(MAIN, /className: `mtf-cell \$\{cls\}`/, 'MTF hücresi yön kodlaması taşımıyor');
  assert.match(MAIN, /Fiyata uzaklık/, 'destek/direnç mesafe bilgisi yok');
  assert.match(CSS, /\.breadth-segments i[^}]*transition:\s*width/, 'genişlik şeridi geçişi yok');
});

/* ==========================================================================
   5) BETTER MOTION — amaçlı, ölçülü, erişilebilir hareket
   ========================================================================== */
test('Better Motion: amaçlı geçişler var, süreler ölçülü, reduced-motion tümünü kapatıyor', () => {
  for (const name of ['viewIn', 'rowIn', 'sparkDraw', 'quoteUp', 'quoteDown', 'indicatorIn', 'msgIn', 'skelPulse']) {
    assert.match(CSS, new RegExp(`@keyframes ${name}`), `eksik animasyon: ${name}`);
  }
  assert.match(MAIN, /function flashQuote\(/, 'canlı fiyat geri bildirimi yok');
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(CSS, /\.spark-svg \.spark-line \{ stroke-dashoffset: 0; \}/);
  // Görünür geçiş süreleri 700ms'yi aşmaz (skeleton/yükleme döngüleri hariç)
  const durations = [...CSS.matchAll(/animation:\s*[\w-]+\s+([\d.]+)s(?![^;]*infinite)/g)].map((m) => Number(m[1]));
  assert.ok(durations.every((d) => d <= 0.7), `çok uzun animasyon: ${durations.filter((d) => d > 0.7)}`);
  assert.match(CSS, /transition:\s*width 420ms var\(--ease\)/, 'genişlik geçişi yumuşak değil');
});

/* ==========================================================================
   6) GERÇEK DOM ENTEGRASYONU — veri akışı bozulmadan yeni arayüz
   ========================================================================== */
test('DOM: ana ekran yeni bileşenleri gerçek veriyle kuruyor', () => {
  const pulse = document.getElementById('home-pulse');
  assert.equal(pulse.childElementCount, 6);
  for (const card of pulse.children) {
    assert.ok(card.querySelector('.pc-name'), 'kotasyon başlığı eksik');
    assert.ok(card.querySelector('.pc-spark'), 'nabız mini grafiği eksik');
    assert.ok(card.querySelector('.pc-price'));
    assert.ok(card.querySelector('.pc-chg'));
  }
  assert.ok(document.querySelector('.resume-card'), 'son grafik şeridi yok');
  assert.equal(document.getElementById('home-watch-count').textContent, '6');
  const first = document.querySelector('#home-watch .wrow');
  assert.ok(first.querySelector('.wrow-spark'), 'sparkline eksik');
  assert.ok(first.querySelector('.chg-pill'), 'değişim rozeti eksik');
  assert.equal(first.querySelector('.wrow-star').getAttribute('aria-pressed'), 'true');
});

test('DOM: radar satırı sayısal kolonları ve istisna etiketlerini ayırıyor', () => {
  const row = app.ui.makeRadarRow({
    id: 'BIST:THYAO', code: 'THYAO', name: 'Türk Hava Yolları', fiyat: 312.5, gunluk: 2.34,
    rsi14: 28, hacimKati: 1.8, skor: 72, emaBull: true, sikisma: false, isTavan: false, isTaban: false,
  });
  const id = row.querySelector('.wrow-id');
  assert.match(id.textContent, /THYAO/);
  assert.match(id.textContent, /EMA\+/);
  assert.ok(!/RSI|HACİM/.test(id.textContent), 'RSI/Hacim etiket yığınına geri dönmüş');
  const score = row.querySelector('.radar-score-track i');
  assert.match(score.getAttribute('style'), /width:\s*72%/);
  const [rsi, vol] = row.querySelectorAll('.rmetric');
  assert.equal(rsi.querySelector('strong').textContent, '28');
  assert.equal(rsi.querySelector('strong').className, 'up', 'aşırı satım RSI yeşil okunmalı');
  assert.equal(vol.querySelector('strong').textContent, '1,8×');
  assert.equal(vol.querySelector('strong').className, 'warn', 'yüksek hacim vurgulanmalı');
  assert.match(row.querySelector('.chg-pill').className, /up/);
  assert.equal(row.dataset.code, 'THYAO');
});

test('DOM: piyasa özeti gerçek dakika/genişlik verisinden oran üretiyor', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    gunluk: i < 12 ? 1.2 : i < 14 ? 0 : -1.1,
    rsi14: i < 3 ? 25 : 50,
    hacimKati: i < 4 ? 2 : 0.8,
    isTavan: i === 0,
    isTaban: false,
  }));
  const dash = document.getElementById('markets-dashboard');
  app.ui.renderMarketDashboard(rows);
  assert.equal(dash.hidden, false);
  const stats = dash.querySelectorAll('.market-stat');
  assert.equal(stats.length, 4);
  assert.equal(stats[0].querySelector('strong').textContent, '20');
  assert.equal(stats[1].querySelector('strong').textContent, '12');
  assert.equal(stats[2].querySelector('strong').textContent, '3');
  assert.equal(stats[3].querySelector('strong').textContent, '4');
  assert.equal(stats[0].getAttribute('aria-pressed'), 'true');
  stats[1].click();
  assert.equal(document.querySelectorAll('.market-stat')[1].getAttribute('aria-pressed'), 'true', 'metrik tıklaması preset seçmeli');
  const breadth = document.getElementById('scan-breadth');
  app.ui.renderBreadth(rows);
  assert.equal(breadth.hidden, false);
  const widths = [...breadth.querySelectorAll('.breadth-segments i')].map((seg) => parseFloat(seg.style.width));
  assert.equal(widths.length, 3, 'genişlik şeridinin üç segmenti yok');
  assert.ok(Math.abs(widths.reduce((a, b) => a + b, 0) - 100) < 0.3, 'genişlik yüzdeleri 100 olmalı');
  assert.match(breadth.textContent, /60%/);
});

test('DOM: zengin veri kartları gerçek skor/MTF değerlerini işliyor', async () => {
  const sc = app.ui.renderScorecardCard({
    score: 74, label: 'Pozitif', tone: 'up',
    parts: [
      { label: 'Trend', pts: 12, max: 20, note: 'EMA20 > EMA50' },
      { label: 'Momentum', pts: -5, max: 20, note: 'RSI zayıf' },
    ],
  }, '1G');
  // Skor sayacı 700ms içinde 0 → hedefe çıkar; animasyon bitişini doğrula.
  await new Promise((r) => setTimeout(r, 760));
  assert.equal(sc.querySelector('.sc-val').textContent, '74');
  const segs = sc.querySelectorAll('.sc-stack i');
  assert.equal(segs.length, 2);
  // Divergan şerit: negatifler solda (Momentum −5 → %29,4), pozitifler sağda (Trend +12 → %70,6).
  assert.equal(segs[0].className, 'down');
  assert.match(segs[0].getAttribute('style'), /width:\s*29\.4%/);
  assert.equal(segs[1].className, 'up');
  assert.match(segs[1].getAttribute('style'), /width:\s*70\.6%/);
  assert.equal(sc.querySelector('.sc-score .sc-val').textContent, '74');

  const mtf = app.ui.renderMtfCard([
    { dilim: '1S', yon: 'yukarı', rsi: 61 },
    { dilim: '4S', yon: 'aşağı', rsi: 42 },
  ], 'THYAO');
  assert.equal(mtf.querySelectorAll('.mtf-cell.up').length, 1);
  assert.equal(mtf.querySelectorAll('.mtf-cell.down').length, 1);
  assert.match(mtf.textContent, /Karışık/);
});

test('DOM: analiz konsolu ve fiyat flaşı gerçek davranıyor', () => {
  const host = document.createElement('div');
  app.ui.renderWelcomeInto(host);
  assert.match(host.textContent, /Teknik değerlendirme/);
  assert.equal(host.querySelectorAll('.qcard').length, 4);
  assert.equal(host.querySelectorAll('.q-num').length, 0, 'dekoratif komut numarası geri geldi');

  const price = document.createElement('span');
  document.body.append(price);
  app.ui.flashQuote(price, 315, 312);
  assert.equal(price.classList.contains('flash-up'), true);
  app.ui.flashQuote(price, 310, 315);
  assert.equal(price.classList.contains('flash-down'), true);
  assert.equal(price.classList.contains('flash-up'), false);
  app.ui.flashQuote(price, 310, 310);
  assert.equal(price.classList.contains('flash-down'), true, 'değişmeyen fiyat flaşı sıfırlamamalı');
  price.remove();
});

test('DOM: görünüm geçişleri, tema ve ayarlar akışı bozulmadı', () => {
  for (const view of ['markets', 'ai', 'home']) {
    app.goView(view);
    assert.equal(document.body.dataset.view, view);
    assert.equal(document.getElementById(`view-${view}`).hidden, false);
  }
  const first = document.documentElement.dataset.theme;
  const expected = first === 'dark' ? 'light' : 'dark';
  document.getElementById('btn-theme').click();
  assert.equal(document.documentElement.dataset.theme, expected);
  assert.equal(document.querySelector('meta[name=theme-color]').content, expected === 'dark' ? '#0e0d0b' : '#f2eee6');
  document.getElementById('btn-theme').click();
  assert.equal(document.documentElement.dataset.theme, first);
  document.getElementById('btn-hub-settings').click();
  assert.equal(document.getElementById('sheet').open, true);
  document.getElementById('btn-sheet-close').click();
});

test('Veri akışı: nabız kartları ek ağ isteği başlatmaz, önbelleği yeniden kullanır', () => {
  const fn = MAIN.match(/function renderPulse\(\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.ok(!/barsOf\(|quoteAsset\(/.test(fn), 'renderPulse yeni ağ isteği oluşturuyor');
  assert.match(MAIN, /function paintPulseSparks\(/, 'önbellekli sparkline boyaması yok');
});

test('DOM: açılış ve testler boyunca yakalanmamış hata yok', () => {
  assert.deepEqual(rejections.map((e) => String(e?.message || e).slice(0, 80)), []);
});

/* ==========================================================================
   7) PERFORMANS — açılış istek disiplini, cache sınırları, hata yüzeyi
   ========================================================================== */
test('Performans: satır işleri ertelenir, spark anlık görüntüsü ve cache sınırları var', () => {
  assert.match(MAIN, /function deferRowJob\(/, 'satır işi erteleme yok');
  assert.match(MAIN, /new IntersectionObserver/, 'görünürlük gözlemcisi yok');
  assert.match(MAIN, /borsam\.sparkSnap\.v1/, 'kalıcı spark anlık görüntüsü yok');
  assert.match(MAIN, /function rememberSpark\(/, 'sınırlı spark kaydı yok');
  assert.match(MAIN, /maxDevicePixelRatio: 2\.5/, 'Vela DPR sınırı yok');
  assert.match(MAIN, /requestIdleCallback/, 'Vela idle ısınması yok');
  assert.match(MAIN, /unhandledrejection/, 'global hata bildirimi yok');
  assert.match(read('../src/yahoo.js'), /barsCache\.size > 160/, 'barsCache sınırı gevşetilmiş');
  assert.match(CSS, /\.wrow \{[^}]*content-visibility: auto/, 'satır content-visibility yok');
});
