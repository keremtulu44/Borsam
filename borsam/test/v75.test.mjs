// Borsam uygulama tarafı v7.5.0 — Ajan Konsolu + görsel erişilebilirlik kapısı.
// Testler DOM gerektirmez: köprü mantığı sahte WebSocket ile, görsel kurallar CSS metni
// üzerinden ve kontrast oranı hesaplanarak doğrulanır.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpBridgeClient, codeOf, isMethodAllowed, PERMISSIONS } from '../src/mcp-bridge.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

function fakeWs() {
  const sent = [];
  return { readyState: 1, send: (s) => sent.push(JSON.parse(s)), sent };
}

function clientWith(handlers, permission = 'chart_alert', onCommand = null) {
  const states = [];
  const client = new McpBridgeClient({
    asyncApproval: true,
    getConfig: () => ({ permission, url: 'https://ornek.workers.dev', token: 'tok' }),
    getCommandContext: () => ({ symbol: 'BIST:THYAO', timeframe: 'D' }),
    handlers,
    onState: (st) => states.push(st),
    onCommand,
  });
  return { client, states };
}

test('AJAN-UI-1: sürüm kimliği uygulama/worker/package dosyalarında aynı', () => {
  // Sabit sürüm yazısı yerine çapraz dosya EŞİTLİĞİ sınanır: her sürüm artışı testi kırmaz,
  // ama uygulama-worker-package kimliklerinden biri kayarsa kapı yine yakalar.
  const app = read('../src/version.js');
  const worker = read('../../src/lib/version.js');
  const grab = (src, re) => src.match(re)?.[1];
  const appVer = grab(app, /APP_VERSION = '([^']+)'/);
  const appBuild = grab(app, /APP_BUILD = (\d+)/);
  const schema = grab(app, /SCHEMA_VERSION = '([^']+)'/);
  assert.ok(appVer && appBuild && schema, 'uygulama sürüm sabitleri okunamadı');
  for (const src of [app, worker]) {
    assert.equal(grab(src, /APP_VERSION = '([^']+)'/), appVer);
    assert.equal(grab(src, /APP_BUILD = (\d+)/), appBuild);
    assert.equal(grab(src, /SCHEMA_VERSION = '([^']+)'/), schema);
  }
  assert.equal(grab(worker, /WORKER_VERSION = '([^']+)'/), appVer);
  assert.equal(JSON.parse(read('../package.json')).version, appVer);
  assert.equal(JSON.parse(read('../../package.json')).version, appVer);
  const rootLock = JSON.parse(read('../../package-lock.json'));
  assert.equal(rootLock.version, appVer);
  assert.equal(rootLock.packages[''].version, appVer);
  const gradle = read('../android/app/build.gradle');
  assert.ok(gradle.includes(`SURUM') ?: '${appBuild}'`), 'Android varsayılan versionCode APP_BUILD ile aynı olmalı');
  const workflow = read('../../.github/workflows/android-apk.yml');
  assert.ok(workflow.includes(`inputs.surum || '${appBuild}'`), 'CI varsayılan sürüm kodu APP_BUILD ile aynı olmalı');
  assert.match(app, /v75p0/);
});

test('AJAN-UI-2: köprü günlüğü araç, süre, hata kodu ve çizim doğrulamasını kaydeder', async () => {
  const ws = fakeWs();
  const { client } = clientWith({
    draw_layer: async () => ({ ok: true, drawn: 3, rendered: 3, verified: true, symbol: 'BIST:THYAO', timeframe: 'D' }),
    capture_chart_image: async () => { throw new Error('Komut zaman aşımı (17 sn).'); },
    toggle_watchlist: async () => ({ ok: true }),
  });

  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '1', method: 'draw_layer', params: { layer: 'destek' } }));
  const pending = ws.sent[0].result;
  assert.equal(pending.status, 'approval_required');
  await client.approveProposal(pending.proposalId, { scopeKey: 'BIST:THYAO#D' });
  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '2', method: 'capture_chart_image', params: {} }));
  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '3', method: 'toggle_watchlist', params: { symbol: 'THYAO' } }));

  const replies = ws.sent.filter((message) => message.type === 'reply');
  assert.equal(replies[0].ok, true);
  assert.equal(replies[0].result.status, 'approval_required');
  assert.equal(replies[1].ok, false);
  assert.equal(replies[2].ok, false, 'chart_alert profili takip listesi yazamaz');

  const [rejected, timeout, drawn] = client.logs; // en yeni önce
  assert.equal(rejected.code, 'permission_denied');
  assert.equal(rejected.tool, 'toggle_watchlist');
  assert.equal(timeout.code, 'timeout');
  assert.equal(timeout.ok, false);
  assert.equal(drawn.tool, 'draw_layer');
  assert.equal(drawn.verified, true);
  assert.equal(drawn.rendered, 3);
  assert.ok(Number.isFinite(drawn.ms));
  assert.ok(drawn.iso);

  const st = client.statsSnapshot();
  assert.equal(st.calls, 3);
  assert.equal(st.ok, 1);
  assert.equal(st.fail, 2);
  assert.equal(st.denied, 1);
  assert.equal(st.verified, 1);
  assert.equal(st.rendered, 3);
  assert.ok(st.avgMs >= 0);
  assert.match(st.sessionStartedAt ?? '', /^\d{4}-/);
});

test('AJAN-UI-3: günlük temizleme sayaçları sıfırlar, hata kodları sözleşmeyle eşleşir', async () => {
  const ws = fakeWs();
  const { client } = clientWith({ get_watchlist: async () => ({ ok: true, watchlist: [] }) });
  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: 'a', method: 'get_watchlist', params: {} }));
  assert.equal(client.statsSnapshot().calls, 1);
  client.resetLogs();
  const st = client.statsSnapshot();
  assert.equal(st.calls, 0);
  assert.equal(st.ok, 0);
  assert.equal(st.successRate, null);
  assert.equal(client.logs.length, 0);
  assert.match(st.sessionStartedAt ?? '', /^\d{4}-/);

  assert.equal(codeOf('render_failed: items[0] görünür alan dışında'), 'render_failed');
  assert.equal(codeOf('Ajan döngüsü tespit edildi: agent_loop_detected'), 'agent_loop_detected');
  assert.equal(codeOf('Dakikalık telefon bütçesi aşıldı (budget_exceeded)'), 'budget_exceeded');
  assert.equal(codeOf('bilinmeyen bir şey'), null);
  assert.equal(codeOf(''), null);
  assert.equal(isMethodAllowed('draw_layer', {}, 'readonly'), false);
  assert.deepEqual(PERMISSIONS.map(([v]) => v), ['readonly', 'chart_alert', 'full']);
});

test('AJAN-UI-4: Ajan Konsolu bağlı, temizleniyor ve ayarlardan erişilebilir', () => {
  const main = read('../src/main.js');
  assert.ok(main.includes('function showAgentConsole()'), 'showAgentConsole tanımlı değil');
  assert.ok(main.includes("id: 'btn-agent-console'"), 'Ajan Konsolu düğmesi yok');
  assert.ok(main.includes('mcpBridge.statsSnapshot()'), 'sayaçlar bağlanmamış');
  assert.ok(main.includes('mcpBridge.resetLogs()'), 'günlük temizleme bağlanmamış');
  assert.ok(main.includes("sheet.addEventListener('close', stopAgentConsole)"), 'panel kapanınca zamanlayıcı durmuyor');
  assert.ok(main.includes('showAgentConsole,'), 'hata ayıklama nesnesine eklenmemiş');
  assert.ok(main.includes("matchMedia?.('(prefers-color-scheme: light)')"), 'sistem teması dikkate alınmıyor');
  assert.ok(!main.includes('curAsset('), 'eski curAsset hatası geri gelmiş');
});

test('AJAN-UI-5: koyu tema ikincil metin kontrastı WCAG AA (≥4.5) ve erişilebilirlik kuralları', () => {
  const css = read('../src/styles.css');
  const src = css.match(/--mute:\s*(#[0-9a-f]{6})/i)?.[1];
  const surface2 = css.match(/--surface-2:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(src && surface2, 'renk değişkenleri bulunamadı');

  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const r = ratio(src, surface2);
  assert.ok(r >= 4.5, `--mute kontrastı ${r.toFixed(2)} < 4.5`);

  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'hareket azaltma desteği yok');
  assert.match(css, /safe-area-inset-left/, 'yatay safe-area payı yok');
  assert.match(css, /#view-chart\) :focus-visible/, 'grafik ekranında odak halkası yok');
  assert.match(css, /\.ac-grid/, 'Ajan Konsolu stilleri yok');
  assert.match(css, /\.mcp-log-row code[^}]*text-overflow:\s*ellipsis/, 'günlük satırı taşma koruması yok');
  assert.match(css, /#toast[^}]*pointer-events:\s*none/, 'toast dokunuşu engelliyor');
  assert.ok(/\.ac-logs[^}]*max-height/.test(css), 'günlük yüksekliği sınırlı değil');
});

test('AJAN-PKG-1: APK imzalayıcı parametreli (sürüm gömülü değil) ve imza sonrası doğruluyor', () => {
  const src = read('../tools/apk_imzala.py');
  assert.match(src, /argparse/, 'APK betiği argüman almıyor (sürüm/paths gömülü)');
  assert.match(src, /add_argument\('--surum'/, '--surum yok');
  assert.match(src, /def verify\(path\)/, 'imza sonrası doğrulama adımı yok');
  assert.match(src, /APK Sig Block 42/, 'v2 imza bloğu imzası yok');
  assert.doesNotMatch(src, /'\/tmp\/imza\/imza\/borsam\.jks'/, 'keystore yolu sabit kodlanmış');
  assert.doesNotMatch(src, /REFERENCE = '\/home\/user\/Borsam\/borsam-v1[12]\.apk'/, 'taban APK sabit kodlanmış');
  assert.match(src, /find_base_apk/, 'taban APK otomatik bulunmuyor');
  // Parola hiçbir zaman yazdırılmamalı (log sızıntısı kapısı).
  assert.doesNotMatch(src, /print\([^)]*password/, 'parola yazdırılıyor');
});

test('AJAN-PKG-2: sürüm kimliği ile imzalı APK adı/versionCode eşleşiyor', () => {
  const app = read('../src/version.js');
  const build = Number(app.match(/APP_BUILD\s*=\s*(\d+)/)?.[1]);
  assert.ok(Number.isFinite(build) && build > 0, 'APP_BUILD okunamadı');
  const names = readdirSync(join(ROOT, '..')).filter((f) => /^borsam-v\d+\.apk$/.test(f));
  if (!names.length) {
    console.log('     (uyarı) imzalı APK yok — paketleme testi yalnız betiği denetledi.');
    return;
  }
  assert.ok(names.includes(`borsam-v${build}.apk`), `beklenen borsam-v${build}.apk yok: ${names.join(', ')}`);
});

test('AJAN-UI-6: ajan komutu kullanıcıya bildirilir, geri bildirim hatası köprüyü durdurmaz', async () => {
  const seen = [];
  let call = 0;
  const { client } = clientWith({
    draw_layer: async () => ({ ok: true, drawn: 2, rendered: 2, verified: true }),
  }, 'chart_alert', (row) => {
    call += 1;
    if (call === 1) throw new Error('bildirim hatası');
    seen.push(row);
  });
  const ws = fakeWs();
  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '1', method: 'draw_layer', params: { layer: 'trend' } }));
  assert.equal(ws.sent[0].ok, true, 'onCommand hatası komut yanıtını bozdu');
  await client.approveProposal(ws.sent[0].result.proposalId, { scopeKey: 'BIST:THYAO#D' });
  await client.handleMessage(ws, JSON.stringify({ type: 'cmd', id: '2', method: 'draw_layer', params: { layer: 'trend' } }));
  const second = ws.sent.find((message) => message.type === 'reply' && message.id === '2');
  await client.approveProposal(second.result.proposalId, { scopeKey: 'BIST:THYAO#D' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].tool, 'draw_layer');
  assert.equal(seen[0].verified, true);
  assert.equal(seen[0].rendered, 2);
  assert.ok(Number.isFinite(seen[0].ms));

  // Ana ekran kancası yalnız grafiği değiştiren komutlarda bildirim üretir.
  const main = read('../src/main.js');
  assert.match(main, /onCommand: \(e\) =>/, 'ana ekranda onCommand kancası yok');
  assert.match(main, /mutating = \[[^\]]*'draw_layer'[^\]]*\]/, 'bildirim listesi grafik komutlarını içermiyor');
  assert.match(main, /showToast\(label/, 'bildirim gösterilmiyor');
});

test('AJAN-UI-7: çizimler zaman dilimine özel saklanır (her TF kendinde kalır)', () => {
  const main = read('../src/main.js');
  // Mantıksal kapsam canonical asset id + TF; fiziksel kayıt eski anahtarı korur.
  assert.match(main, /const storeKey = \(\) => canonicalScopeKey/, 'canonical scope kullanılmıyor');
  assert.match(main, /const nextStorageScope = storageScopeKey\(nextScope\)/, 'legacy storage eşlemesi yok');
  // Kapsam değişince önce eski kapsam kaydedilir, sonra yenisi yüklenir.
  assert.match(main, /function restoreScope\(scope/, 'kapsam geri yükleme yok');
  assert.match(main, /save\(`draw\.\$\{previousStorageScope\}`/, 'eski TF çizimleri kaydedilmiyor');
  assert.match(main, /load\(`draw\.\$\{nextStorageScope\}`/, 'yeni TF çizimleri yüklenmiyor');
  // TF değişimi de kapsam değişimi sayılmalı (yalnız sembol değişiminde değil).
  assert.match(main, /if \(nextScope !== loadedScope\) restoreScope\(nextScope/, 'TF değişimi kapsamı yenilemiyor');
  // Eski sembol-bazlı kayıt tek seferlik taşınır.
  assert.match(main, /migrateFrom: legacyStoreKey\(\)/, 'eski çizimler taşınmıyor');
});
