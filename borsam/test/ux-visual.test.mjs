// Görsel/deneyim sözleşmeleri: tembel grafik motoru, tema token'ları,
// iskelet/parlaklık, sparkline dolgusu, toast kuyruğu ve alarm uyarı bandı.
// Bu testler "görünmez" gerilemeleri yakalar (ör. tekrar statik Vela importu,
// tanımsız CSS değişkeni yüzünden açık temada kaybolan kart kenarlığı).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { touchDrawingCatalog, toolIconPath } from '../src/touch-drawings.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('grafik motoru tembel: main.js Vela/Pine/touch-drawings paketlerini statik import etmiyor', () => {
  const main = read('../src/main.js');
  assert.ok(!/from '@luxalgo\/vela/m.test(main), 'Vela statik import edilmiş (açılış paketi şişer)');
  assert.ok(!/from '@luxalgo\/vela-pinets'/.test(main), 'Pine motoru statik import edilmiş');
  assert.ok(!/from '\.\/touch-drawings\.js'/.test(main), 'touch-drawings statik import edilmiş (Vela’yı çeker)');
  assert.match(main, /import\('@luxalgo\/vela\/workspace'\)/, 'tembel yükleyici yok');
  assert.match(main, /await loadVela\(\)/, 'ensureChart modülleri beklemiyor');
  // İskelet: motor yüklenirken geri bildirim verilir.
  assert.match(main, /showChartSkeleton\(\)/, 'grafik iskeleti açılmıyor');
  assert.match(main, /hideChartSkeleton\(\)/, 'grafik iskeleti kapanmıyor');
});

test('tembel yükleyici sözleşmesi: dışa aktarım adları gerçekten var', async () => {
  const workspace = await import('@luxalgo/vela/workspace');
  const plugin = await import('@luxalgo/vela/plugin');
  const locale = await import('@luxalgo/vela/locales/tr');
  const pinets = await import('@luxalgo/vela-pinets');
  const touch = await import('../src/touch-drawings.js');
  assert.equal(typeof workspace.VelaWorkspace, 'function');
  assert.equal(typeof plugin.registerLocale, 'function');
  assert.ok(locale.default && locale.default.messages, 'tr locale sözlüğü yok');
  assert.equal(typeof pinets.PineWorkerEngine, 'function');
  assert.equal(typeof touch.BorsamTouchDrawings, 'function');
  assert.equal(typeof touch.touchDrawingCatalog, 'function');
});

test('tema token’ları tanımlı: onay kartı/ajan konsolu açık temada çerçevesiz kalmıyor', () => {
  const css = read('../src/styles.css');
  const root = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  assert.match(root, /--border:\s*var\(--line\)/, '--border tanımlı değil (beyaz-saydam fallback aktif)');
  assert.match(root, /--gold:\s*var\(--accent\)/, '--gold tanımlı değil');
  assert.match(root, /--r-sm:/, 'yarıçap ölçeği yok');
});

test('açık temada altın vurgu metin olarak WCAG AA’yı korur', () => {
  const css = read('../src/styles.css');
  const block = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  const hex = (name) => block.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];
  const accent = hex('accent');
  const bg = hex('bg');
  const surface = hex('surface');
  assert.ok(accent && bg && surface, 'açık tema değişkenleri eksik');
  const lum = (h) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  for (const [name, hexValue] of [['bg', bg], ['surface', surface]]) {
    const r = ratio(accent, hexValue);
    assert.ok(r >= 4.5, `--accent/${name} kontrastı ${r.toFixed(2)} < 4.5`);
  }
});

test('canlı fiyat rakamları sabit genişlikte (titremesiz)', () => {
  const css = read('../src/styles.css');
  assert.match(css, /#t-price[^}]*font-variant-numeric:\s*tabular-nums/, '#t-price tabular-nums değil');
  assert.match(css, /#t-chg[^}]*font-variant-numeric:\s*tabular-nums/, '#t-chg tabular-nums değil');
});

test('ana ekran nabız kartları yerinde güncelleniyor (DOM yeniden kurulmuyor)', () => {
  const main = read('../src/main.js');
  assert.match(main, /const pulseEls = new Map\(\)/, 'nabız kartı tutamacı yok');
  assert.match(main, /function paintPulseCard\(/, 'yerinde boyama fonksiyonu yok');
  const fn = main.match(/function renderPulse\(\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(fn, /paintPulseCard\(/, 'renderPulse yerinde boyamıyor');
});

test('sparkline alan dolgusu ve skor katkı şeridi animasyonu tanımlı', () => {
  const main = read('../src/main.js');
  const css = read('../src/styles.css');
  assert.match(main, /createElementNS\(SVG_NS, 'polygon'\)/, 'sparkline alan dolgusu yok');
  assert.match(css, /\.spark-stop-top[^}]*stop-color:\s*currentColor/, 'gradyan durağı rengi bağlı değil');
  assert.match(main, /className: 'sc-stack'/, 'skor katkı şeridi sınıfı yok');
  assert.ok(!main.includes('class="ring-in"'), 'dekoratif skor halkası geri geldi');
  assert.match(css, /\.sc-stack i[^}]*transition:\s*width/, 'skor şeridi geçişi yok');
});

test('toast kuyruğu sıralı ve sayaçlı; #toast dokunuşu yine engellemiyor', () => {
  const main = read('../src/main.js');
  const css = read('../src/styles.css');
  assert.match(main, /TOAST_QUEUE_MAX/, 'kuyruk sınırı yok');
  assert.match(main, /function advanceToast\(/, 'sıralı gösterim yok');
  assert.match(css, /#toast\[data-more\]/, 'kuyruk sayacı stili yok');
  assert.match(css, /#toast[^}]*pointer-events:\s*none/, 'toast dokunuşu engelliyor');
});

test('alarm tetiklendiğinde uygulama içi uyarı bandı + titreşim var', () => {
  const main = read('../src/main.js');
  const css = read('../src/styles.css');
  assert.match(main, /function showAlarmBanner\(/, 'alarm bandı yok');
  assert.match(main, /navigator\.vibrate\?\.\(/, 'titreşim yok');
  assert.match(main, /alarmHaptic\(\); showAlarmBanner\(bannerLines\)/, 'alarm döngüsü bandı göstermiyor');
  assert.match(css, /#alarm-banner\s*\{/, 'alarm bandı stili yok');
});

test('açılışta tarama ayarı var ve açılış akışını gerçekten kapatıyor', () => {
  const main = read('../src/main.js');
  assert.match(main, /autoScan: true/, 'varsayılan ayar yok');
  assert.match(main, /id: 's-autoscan'/, 'ayar anahtarı yok');
  assert.match(main, /if \(settings\.autoScan !== false\) \{\s*\n\s*ensureMarketsScan/, 'açılış taraması ayara bağlı değil');
});

test('çizim paleti: her araçta kendi/grubunun ikonu, bilinmeyen türde güvenli yedek', () => {
  const catalog = touchDrawingCatalog();
  const icons = new Set(catalog.map((tool) => tool.icon));
  assert.ok(icons.size >= 15, `araç ikon çeşitliliği ${icons.size} < 15`);
  for (const tool of catalog) {
    assert.ok(/^M/.test(tool.icon), `${tool.type} için ikon yolu geçersiz`);
    assert.ok(!tool.icon.includes('undefined'), `${tool.type} için ikon yolu bozuk`);
  }
  assert.equal(toolIconPath('bilinmeyen-tur', 'bilinmeyen-grup'), toolIconPath('x', 'other'));
  assert.match(toolIconPath('trendline'), /^M/, 'trendline ikonu yok');
});

// ---------- Çizim düzenleme (v7.8) ----------
test('çizim düzenleme mantığı: seçim z-sırasına uyar, mıknatıs ve HUD bağlı', () => {
  const touch = read('../src/touch-drawings.js');
  const edit = read('../src/drawing-edit.js');
  const css = read('../src/styles.css');
  const main = read('../src/main.js');
  // Yanlış nesne yakalama hatası: ham ters liste yerine zIndex sıralaması.
  assert.ok(!/for \(const doc of (\[\.\.\.docs\]|docs)\.reverse\(\)/.test(touch), 'isabet testi yine ham ters liste kullanıyor');
  assert.match(touch, /for \(const doc of hitOrder\(docs\)\)/, 'isabet testi z-sırasını kullanmıyor');
  assert.match(touch, /import \{[\s\S]{0,220}hitOrder[\s\S]{0,220}\} from '\.\/drawing-edit\.js'/, 'drawing-edit bağlı değil');
  // Mıknatıs: OHLC + çizim seviyeleri.
  assert.match(touch, /snapAt\(x, y, paneId\)/, 'mıknatıs hesabı yok');
  assert.match(edit, /priceCandidates/, 'OHLC adayları yok');
  assert.match(main, /getBars: \(\) => bars\(\)/, 'mıknatısa mum verisi verilmiyor');
  assert.match(main, /settings\.drawingSnap/, 'mıknatıs tercihi kalıcı değil');
  // Tek dokunuş panel açmaz; çift dokunuş/HUD açar.
  assert.match(touch, /onOpenStyle/, 'stil paneli açma kancası yok');
  assert.ok(!/this\.select\(hit\.id, \{ open: true \}\)/.test(touch), 'tek dokunuş hâlâ panel açıyor');
  assert.match(touch, /DOUBLE_TAP_MS/, 'çift dokunuş algısı yok');
  // HUD: seçili nesne için eylem çubuğu + gerçek CSS.
  for (const action of ['style', 'copy', 'lock', 'visibility', 'front', 'back', 'delete']) {
    assert.match(touch, new RegExp(`action: '${action}'`), `HUD eylemi yok: ${action}`);
  }
  assert.match(css, /#chart > \.borsam-touch-hud \{/, 'seçim çubuğu stili yok');
  assert.match(css, /#chart > \.borsam-touch-actions \{/, 'yerleştirme çubuğu hâlâ biçimsiz');
  assert.match(css, /\.borsam-touch-hud\[data-side="below"\]/, 'dar alanda çubuk aşağı inmiyor');
  // Klavye: ince ayar tek işlemde yazılır, silme geri alınabilir.
  assert.match(touch, /this\.nudge\(direction, \{ large: Boolean\(event\.shiftKey\) \}\)/, 'ok tuşu ince ayarı yok');
  assert.match(touch, /flushNudge\(/, 'klavye birikimi tek işlemde yazılmıyor');
  assert.match(main, /label: 'Geri al'/, 'silme sonrası geri al yok');
  assert.match(css, /#toast\[data-action\] \{ pointer-events: auto/, 'eylemli toast tıklanamıyor');
});

test('çoklu seçim: grafik ve nesne ağacı aynı listeyi paylaşır', () => {
  const touch = read('../src/touch-drawings.js');
  const main = read('../src/main.js');
  assert.match(touch, /this\.selectedIds = \[\]/, 'çoklu seçim durumu yok');
  assert.match(touch, /select\(value, \{ additive = false/, 'eklemeli seçim yok');
  assert.match(touch, /instance\.anchors = translatedAnchors\(entry\.doc\.anchors, dt, dp\)/, 'çoklu sürükleme diğer nesneleri taşımıyor');
  assert.match(touch, /updateMany\(list\)/, 'çoklu yazma tek işlemde değil');
  assert.match(main, /touchDrawings\?\.select\(list, \{ open: false \}\)/, 'panel seçimi grafiğe çoklu yansımıyor');
  assert.match(main, /duplicate: \(ids\) => duplicateDrawings\(ids\)/, 'panelden kopyalama bağlı değil');
});

test('stil paneli: renk şeridi + ikon, grup başlığı, dirty sayaç ve güvenli kapatma', () => {
  const ui = read('../src/drawing-style-ui.js');
  const style = read('../src/drawing-style.js');
  const css = read('../src/styles.css');
  assert.match(style, /typeLabel: toolLabel\(type\)/, 'satırlarda okunur araç adı yok');
  assert.match(style, /color: normalizeColor\(drawing\?\.style\?\.lineColor/, 'satır rengi (şerit) yok');
  assert.match(ui, /object-tree-swatch/, 'renk şeridi DOM’da yok');
  assert.match(ui, /object-tree-icon/, 'araç ikonu DOM’da yok');
  assert.match(ui, /object-tree-group/, 'grup başlığı yok');
  assert.match(ui, /renameGroup/, 'grup yeniden adlandırma yok');
  assert.match(ui, /deleteGroup/, 'grup çözme yok');
  assert.match(ui, /Uygula \(\$\{summary\.count\}\)/, 'dirty sayaçlı Uygula düğmesi yok');
  assert.match(ui, /Kaydedilmemiş değişiklik var/, 'kapatma sessizce draft atabiliyor');
  assert.match(css, /\.object-tree-swatch/, 'renk şeridi stili yok');
  assert.match(css, /\.object-tree-group/, 'grup başlığı stili yok');
  assert.match(css, /\.icon-btn/, 'ikon düğme stili yok');
});

test('çizim ikon/etiket tablosu Vela’sız modülde: panel motoru yüklemiyor', () => {
  const icons = read('../src/drawing-icons.js');
  assert.ok(!/@luxalgo\/vela/.test(icons), 'drawing-icons Vela import ediyor (panel açılışı şişer)');
  assert.match(icons, /export function toolIconPath/, 'toolIconPath dışa verilmiyor');
  assert.match(icons, /export const TYPE_LABELS/, 'Türkçe araç adları yok');
  const touch = read('../src/touch-drawings.js');
  assert.match(touch, /from '\.\/drawing-icons\.js'/, 'dokunmatik katman ortak tabloyu kullanmıyor');
  assert.ok(!/const TOOL_ICON_PATHS = \{/.test(touch), 'ikon tablosu iki yerde kopyalanmış');
});

// ---------- Görsel kimlik (v7.8): "AI moru" yerine mürekkep + altın + çelik ----------
test('palet: mor-indigo kimlik kaldırıldı, token’lar tanımlı', () => {
  const css = read('../src/styles.css');
  const dark = css.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const light = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  // Eski imza renkleri hiçbir yerde kalmamalı (chart katmanı hariç CSS'te).
  for (const legacy of ['#818cf8', '#a5b4fc', '#4f46e5', '#7c3aed', 'rgba(129, 140, 248']) {
    assert.ok(!css.includes(legacy), `eski indigo kimlik CSS'te duruyor: ${legacy}`);
  }
  for (const block of [dark, light]) {
    for (const token of ['--accent', '--ai', '--ai-2', '--ai-line', '--ai-soft', '--btn-primary', '--on-primary', '--shadow-soft']) {
      assert.ok(block.includes(`${token}:`), `token eksik: ${token}`);
    }
    assert.ok(!block.includes('linear-gradient(135deg'), 'CTA hâlâ 135° mor gradient kullanıyor');
  }
  assert.ok(dark.includes('--font-ui:'), 'ortak yazı tipi token’ı yok');
  // Sert kodlanmış indigo kenarlıkları token’a bağlanmış olmalı.
  assert.ok(!/rgba\(129, 140, 248/.test(css), 'sert kodlanmış indigo kenarlık kaldı');
  assert.match(css, /--btn-primary:\s*linear-gradient/, 'birincil eylem gradyanı tanımsız');
});

test('palet: asistan/odak rengi çelik mavisi, odak halkası marka altını', () => {
  const css = read('../src/styles.css');
  const dark = css.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const ai = dark.match(/--ai:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(ai, '--ai tanımsız');
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(ai.slice(i, i + 2), 16));
  assert.ok(b > r + 24 && b > g, `--ai çelik mavisi değil (${ai})`);
  assert.match(css, /:focus-visible \{\s*outline: 2px solid var\(--accent\)/, 'odak halkası marka renginde değil');
  assert.match(css, /--font-ui:\s*"IBM Plex Sans"/, 'ortak yazı tipi yığını yok');
});

test('açık tema zemini sıcak kâğıt tonunda ve altın AA korunuyor', () => {
  const css = read('../src/styles.css');
  const light = css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const bg = light.match(/--bg:\s*(#[0-9a-f]{6})/i)?.[1];
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  assert.ok(r > b, `açık tema zemini sıcak değil (${bg})`);
  assert.ok(r - b >= 4, 'zemin hâlâ nötr/soğuk gri');
});

test('klavye kısayolları yalnız grafik odağındayken çalışır', () => {
  const touch = read('../src/touch-drawings.js');
  assert.match(touch, /target\.closest\('dialog, #sheet, #chat, #dock, #bnav, #hub-top, #ask/, 'panel/sohbet içinde ok tuşu çizimi kaydırıyor');
});

// ---------- Genel görsel kontrol (v7.9): kontrast, hedef boyutu, katman, taşma ----------
const _hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const _lum = (h) => {
  const [r, g, b] = _hex(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const _ratio = (a, b) => {
  const [x, y] = [_lum(a), _lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const themeBlock = (css, which) =>
  (which === 'dark'
    ? css.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1]
    : css.match(/:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/)?.[1]) ?? '';

test('kontrast: koyu temada düşüş rengi en açık yüzeyde de AA', () => {
  const dark = themeBlock(read('../src/styles.css'), 'dark');
  const down = dark.match(/--down:\s*(#[0-9a-f]{6})/i)?.[1];
  const surface3 = dark.match(/--surface-3:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(down && surface3, 'token eksik');
  const r = _ratio(down, surface3);
  assert.ok(r >= 4.5, `--down ${down} / --surface-3 ${surface3} kontrastı ${r.toFixed(2)} (AA altı)`);
});

test('kontrast: açık tema birincil düğme gradyanı beyaz metinle AA', () => {
  const light = themeBlock(read('../src/styles.css'), 'light');
  const stops = [...(light.match(/--btn-primary:[^;]+/) ?? [''])[0].matchAll(/#[0-9a-f]{6}/gi)]
    .map((m) => m[0]);
  const onPrimary = light.match(/--on-primary:\s*(#[0-9a-f]{6})/i)?.[1] ?? '#ffffff';
  assert.ok(stops.length >= 2, 'CTA gradyanı iki duraktan oluşmalı');
  for (const stop of stops) {
    const r = _ratio(stop, onPrimary);
    assert.ok(r >= 4.5, `CTA durağı ${stop} beyaz metinle ${r.toFixed(2)} (AA altı)`);
  }
});

test('dokunmatik: parmak hedefleri 40px, ana eylemler 44px', () => {
  const css = read('../src/styles.css');
  const coarse = css.match(/@media \(pointer: coarse\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(coarse, /\.icon, \.mini-ic \{[^}]*min-width: var\(--ctl-md\)/, 'ikon hedefi 40px (--ctl-md) değil');
  assert.match(coarse, /\.btn \{ min-height: var\(--ctl-lg\); \}/, 'ana düğme 44px (--ctl-lg) değil');
  assert.match(coarse, /\.chip \{ min-height: var\(--ctl-sm\); \}/, 'çip hedefi büyütülmemiş');
  assert.match(coarse, /\.row \.mini \{[^}]*min-width: var\(--ctl-md\)/, 'liste mini düğmesi küçük');
  assert.match(coarse, /\.mbar-acts button \{[^}]*height: var\(--ctl-sm\)/, 'grafik araç çubuğu küçük');
});

test('tipografi: 10.5px altı yazı boyutu kalmadı', () => {
  const css = read('../src/styles.css');
  const small = [...css.matchAll(/font-size:\s*([\d.]+)px/g)]
    .map((m) => Number(m[1]))
    .filter((v) => v < 10.5);
  assert.deepEqual(small, [], `çok küçük yazı boyutları: ${[...new Set(small)].join(', ')}`);
});

test('katman: #dock tek z-index taşır, HUD sohbet panelinin altında kalır', () => {
  const css = read('../src/styles.css');
  const dockRules = [...css.matchAll(/#dock\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('\n');
  const dockZ = [...dockRules.matchAll(/z-index:\s*(\d+)/g)].map((m) => m[1]);
  assert.equal(dockZ.length, 1, `#dock içinde ${dockZ.length} z-index var (ölü kural)`);
  const hud = css.match(/#chart > \.borsam-touch-hud\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const hudZ = Number(hud.match(/z-index:\s*(\d+)/)?.[1]);
  const chatZ = Number(css.match(/#chat\s*\{[\s\S]*?z-index:\s*(\d+)/)?.[1]);
  assert.ok(hudZ && chatZ && hudZ < chatZ, `HUD (${hudZ}) sohbet panelinin (${chatZ}) üstüne biniyor`);
});

test('taşma: seçim çubuğu genişliği sınırlı, dar ekranda sıkışıyor', () => {
  const css = read('../src/styles.css');
  const hud = css.match(/#chart > \.borsam-touch-hud\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(hud, /max-width: calc\(100% - 12px\)/, 'HUD genişlik sınırı yok (360px ekranda taşar)');
  const narrow = css.match(/@media \(max-width: 400px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(narrow, /\.borsam-touch-hud-label \{ display: none; \}/, 'dar ekranda etiket gizlenmiyor');
  assert.match(narrow, /\.borsam-touch-hud-btn \{ width: var\(--ctl-sm\)/, 'dar ekranda düğmeler daralmıyor');
});

test('palet: arayüzde sabit indigo/menekşe gölge kalıntısı yok', () => {
  const css = read('../src/styles.css');
  for (const legacy of ['rgba(99, 102, 241', 'rgba(139, 92, 246', 'rgba(165, 180, 252']) {
    assert.ok(!css.includes(legacy), `eski mor gölge kaldı: ${legacy}`);
  }
});

test('grafik paleti: analiz renkleri de mat tonlarda (neon yok)', () => {
  const draw = read('../src/draw.js');
  for (const neon of ['#818cf8', '#c084fc', '#a78bfa', '#eab308', '#f43f5e']) {
    assert.ok(!draw.includes(neon), `grafik paletinde neon ton kaldı: ${neon}`);
  }
  assert.match(draw, /export const UP = '#2fbb8b'/, 'yükseliş rengi güncel değil');
});
