// 2027-01-01 denetimi (W-doc): sürüm kimliği ve araç yüzeyi TEK kaynaklıdır; dokümanlar
// o kaynağı tekrar eder. Denetimde bulunan gerçek sürüklenme: README "v7.7.0 / build 20"
// diyordu, pakette 7.9.0/22 yaşıyordu; SURUM-DAGITIMI tablosu 7.7.0/20 + sözleşme
// 2026-12-26.a4 gösteriyordu; AJAN-PROMPTU*.md "29 araç" ve sözleşme 2026-12-25.a1
// anlatıyordu. Dışarıdaki ajan bayat yüzeyle çalışıyordu.
// Bu test, sürüm yükseltirken dokümanı güncellemeyi UNUTMAYI kırık build'e çevirir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MCP_TOOLS } from '../src/mcp.js';
import { APPROVAL_PROTOCOL_VERSION } from '../shared/approval-contract.js';
import { ALERT_PROTOCOL_VERSION } from '../shared/alert-contract.js';
import { SCHEMA_VERSION } from '../src/lib/version.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const val = (src, re, where) => {
  const m = src.match(re);
  assert.ok(m, `${where} içinde ${re} bulunamadı`);
  return m[1];
};

const appVer = val(read('borsam/src/version.js'), /APP_VERSION = '([^']+)'/, 'borsam/src/version.js');
const appBuild = val(read('borsam/src/version.js'), /APP_BUILD = (\d+)/, 'borsam/src/version.js');
const workerVer = val(read('src/lib/version.js'), /APP_VERSION = '([^']+)'/, 'src/lib/version.js');
const workerBuild = val(read('src/lib/version.js'), /APP_BUILD = (\d+)/, 'src/lib/version.js');
const rootPkg = JSON.parse(read('package.json'));
const appPkg = JSON.parse(read('borsam/package.json'));
const contract = APPROVAL_PROTOCOL_VERSION;
const toolCount = MCP_TOOLS.length;
const ver = appVer.replace(/\./g, '\\.');

test('kaynaklar kendi içinde tutarlı (iki package.json + iki version.js)', () => {
  assert.equal(appVer, workerVer, 'worker ve uygulama sürümü ayrı kaldı');
  assert.equal(appBuild, workerBuild, 'versionCode ayrı kaldı');
  assert.equal(appPkg.version, appVer, 'borsam/package.json sürümü version.js ile aynı değil');
  assert.equal(rootPkg.version, appVer, 'kök package.json sürümü version.js ile aynı değil');
  assert.match(SCHEMA_VERSION, /^\d{4}-\d{2}-\d{2}\.v\d+$/, 'şema sürümü biç bozuk');
});

test('dokümanlar güncel sürüm kimliğini taşıyor', () => {
  const root = read('README.md');
  assert.match(root, new RegExp(`# Borsam v${ver} / Build ${appBuild}\\b`), 'README başlığı bayat');
  assert.match(
    read('borsam/README.md'),
    new RegExp(`# Borsam v${ver} \\(Build ${appBuild} / versionCode ${appBuild}\\)`),
    'borsam README başlığı bayat',
  );
  const yayin = read('SURUM-DAGITIMI.md');
  assert.match(yayin, new RegExp(`\\| Sürüm \\| \\\`${appVer}\\\` \\|`), 'SURUM-DAGITIMI sürüm satırı bayat');
  assert.match(yayin, new RegExp(`\\| Build \\(versionCode\\) \\| \\\`${appBuild}\\\` \\|`), 'SURUM-DAGITIMI build satırı bayat');
  assert.match(yayin, new RegExp(`\\| Şema \\| \\\`${SCHEMA_VERSION}\\\` \\|`), 'SURUM-DAGITIMI şema satırı bayat');
  assert.match(yayin, new RegExp(`\\| Ajan sözleşmesi \\| \\\`${contract}\\\``), 'SURUM-DAGITIMI sözleşme sürümü bayat');
});

test('ajan promptları güncel araç sayısını ve sözleşme sürümünü anlatıyor', () => {
  for (const file of ['AJAN-PROMPTU.md', 'AJAN-PROMPTU-detayli.md']) {
    const s = read(file);
    assert.ok(s.includes(`${toolCount} araç`), `${file} güncel araç sayısını (${toolCount}) yazmıyor`);
    assert.ok(s.includes(contract), `${file} güncel sözleşme sürümünü (${contract}) yazmıyor`);
  }
});

test('bayat sürüm/araç izi taşıyan doküman bırakılmaz (sürüklenme bekçisi)', () => {
  const staleToolCounts = ['23 araç', '24 araç', '25 araç', '29 araç', '30 araç', '37 araç', '39 araç'];
  const staleContracts = ['2026-12-24.a1', '2026-12-25.a1', '2026-12-25.a2', '2026-12-25.a3', '2026-12-26.a4'];
  const files = ['README.md', 'AJAN-PROMPTU.md', 'AJAN-PROMPTU-detayli.md', 'SURUM-DAGITIMI.md', 'AI-ASISTAN-TAM-PLAN-2026-12-27.md'];
  for (const file of files) {
    const s = read(file);
    // Geçmiş sürüm bölümleri (CHANGELOG/plan notu) bayat sayıyı bilinçli anabilir;
    // yalnız "şu an" anlatan satırları denetliyoruz: prompt dosyaları ve dağıtım kılavuzu.
    if (file.startsWith('AJAN-PROMPTU') || file === 'SURUM-DAGITIMI.md') {
      for (const stale of staleToolCounts) {
        assert.ok(!s.includes(stale), `${file} bayat araç sayısı içeriyor: ${stale}`);
      }
      for (const stale of staleContracts) {
        assert.ok(!s.includes(stale), `${file} bayat sözleşme sürümü içeriyor: ${stale}`);
      }
    }
    // Worker'ın ajana servis ettiği kılavuz da aynı sözleşmeyi anlatmalı.
    if (file === 'AJAN-PROMPTU.md') assert.ok(!/contractVersion 2026-12-25/.test(s));
  }
  const guide = read('src/guide.js');
  for (const stale of staleContracts) assert.ok(!guide.includes(stale), 'src/guide.js bayat sözleşme sürümü taşıyor');
  assert.ok(!/\b29 araç\b/.test(guide), 'src/guide.js bayat araç sayısı taşıyor');
});

test('paylaşılan protokol sürümleri denetim notuna işlenmiştir', () => {
  const root = read('README.md');
  assert.ok(root.includes(ALERT_PROTOCOL_VERSION), `README alarm protokolü sürümünü (${ALERT_PROTOCOL_VERSION}) anmalı`);
  assert.ok(root.includes(contract), 'README güncel ajan sözleşmesi sürümünü anmalı');
});
