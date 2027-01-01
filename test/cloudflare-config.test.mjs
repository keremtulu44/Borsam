import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const config = read('../wrangler.toml');
const release = read('../scripts/yayinla.sh');
const guide = read('../src/guide.js');

test('Cloudflare prod/preview bindings are explicit and isolated', () => {
  assert.match(config, /main = "src\/index\.js"/);
  assert.match(config, /workers_dev = true/);
  assert.match(config, /preview_urls = true/);
  assert.match(config, /redact_query_string = true/);
  assert.match(config, /new_sqlite_classes = \["PhoneRelay"\]/);

  const previewBinding = config.split('[[previews.durable_objects.bindings]]')[1];
  assert.ok(previewBinding, 'preview PHONE_RELAY binding bulunmalı');
  assert.match(previewBinding, /name = "PHONE_RELAY"/);
  assert.match(previewBinding, /class_name = "PhoneRelay"/);
  // script_name would point at the parent Worker and share production state.
  assert.doesNotMatch(previewBinding, /script_name/);
});

test('release archives contain every runtime import and remain side-effect free by default', () => {
  for (const path of ['../shared/approval-contract.js', '../shared/alert-contract.js']) {
    assert.ok(existsSync(new URL(path, import.meta.url)), `${path} runtime import eksik`);
  }
  assert.match(release, /zip -qr "\$CIKTI\/\$KAYNAK" src test shared scripts/);
  assert.match(release, /package\.json package-lock\.json wrangler\.toml README\.md SURUM-DAGITIMI\.md/);
  assert.match(release, /zip -qr "\$CIKTI\/\$WORKER" src shared package\.json package-lock\.json wrangler\.toml README\.md/);
  assert.match(release, /if \[\[ \$SURUMLE -eq 1 \|\| \$ASSET_DENE -eq 1 \]\]; then/);
  assert.match(release, /GitHub Release: atlandı/);

  const pkg = JSON.parse(read('../package.json'));
  assert.match(pkg.scripts['cf:check'], /wrangler deploy --dry-run/);
});

test('1010 guidance distinguishes workers.dev from a customer WAF zone', () => {
  assert.match(guide, /workers\.dev/);
  assert.match(guide, /Browser Integrity Check Cloudflare tarafından kapatılamaz/);
  assert.match(guide, /WebSocket API'si User-Agent başlığını doğrudan ayarlayamaz/);
  assert.match(guide, /custom domain\/route/);
  assert.match(guide, /\/ws\/phone/);
});
