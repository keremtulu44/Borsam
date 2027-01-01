import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, '..');            // borsam/
const repoRoot = path.resolve(appRoot, '..');        // depo kökü
const TOOL = path.join(appRoot, 'tools', 'apk_imza_dogrula.py');
const KEystore = path.join(appRoot, 'imza', 'borsam.jks');
const PROPS = path.join(appRoot, 'imza', 'imza.properties');

// README'de "kalıcı kimlik" olarak belgelenen parmak izi — build 17/18'den beri
// kullanılan sertifika. Bu sabit değişirse cihazda kurulu sürümün üzerine
// güncelleme kurulamaz (INSTALL_FAILED_UPDATE_INCOMPATIBLE).
const KALICI = 'DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7';

function pythonAvailable() {
  try {
    execFileSync('python3', ['--version'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}
const py = pythonAvailable();

/* ---------- sahte APK üreteci: APK İmzalama Bloğu çerçevesi ---------- */

function derCert(cn = 'Borsam') {
  // Parser'ın beklediği şekil: 30 82 <len:2> 30 <...> ve içinde CN metni.
  const body = Buffer.concat([
    Buffer.from([0x30, 0x82, 0x01, 0x00]),           // tbsCertificate SEQUENCE
    Buffer.from(`CN = ${cn}, O = Borsam, C = TR`),
    Buffer.alloc(320, 0x5a),
  ]);
  const total = body.length;
  return Buffer.concat([
    Buffer.from([0x30, 0x82, (total >> 8) & 0xff, total & 0xff]),
    body,
  ]);
}

function signingBlock(pairs) {
  const ids = Buffer.concat(
    pairs.map(({ id, data }) => {
      const payload = Buffer.alloc(4 + data.length);
      payload.writeUInt32LE(data.length, 0);
      data.copy(payload, 4);
      const inner = Buffer.alloc(8 + 4 + payload.length);
      inner.writeUInt32LE(id, 0);
      payload.copy(inner, 4);
      const frame = Buffer.alloc(8 + inner.length);
      frame.writeBigUInt64LE(BigInt(inner.length), 0);
      inner.copy(frame, 8);
      return frame;
    }),
  );
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(ids.length + 8 + 16), 0);
  return Buffer.concat([size, ids, size, Buffer.from('APK Sig Block 42', 'latin1')]);
}

function fakeApk(certs, tail = 22) {
  const central = Buffer.alloc(600, 0x11);
  const eocd = Buffer.alloc(tail);
  eocd.writeUInt32LE(0x06054b50, 0);
  return Buffer.concat([central, signingBlock(certs), eocd]);
}

function runTool(file, beklenen) {
  const args = [TOOL, file];
  if (beklenen) args.push(`--beklenen=${beklenen}`);
  try {
    return { code: 0, out: execFileSync('python3', args, { encoding: 'utf8' }) };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout || ''}${e.stderr || ''}` };
  }
}

const fp = (buf) =>
  createHash('sha256').update(buf).digest('hex').toUpperCase().replace(/../g, '$&:').slice(0, 95);

/* ---------- araç davranışı ---------- */

test('araç: v2 bloğundaki sertifikanın SHA-256 parmak izini doğru okur', { skip: !py && 'python3 yok' }, () => {
  const der = derCert();
  const apk = path.join(appRoot, '.tmp-imza-test-v2.apk');
  fs.writeFileSync(apk, fakeApk([{ id: 0x7109871a, data: der }]));
  try {
    const r = runTool(apk);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /FINGERPRINT=/);
    assert.ok(r.out.includes(fp(der)), `beklenen ${fp(der)} · çıktı:\n${r.out}`);
  } finally {
    fs.rmSync(apk, { force: true });
  }
});

test('araç: v2 + v3 birlikte ve aynı sertifika → tek parmak izi', { skip: !py && 'python3 yok' }, () => {
  const der = derCert();
  const apk = path.join(appRoot, '.tmp-imza-test-v23.apk');
  fs.writeFileSync(apk, fakeApk([{ id: 0x7109871a, data: der }, { id: 0xf05368c0, data: der }]));
  try {
    const r = runTool(apk);
    assert.equal(r.code, 0, r.out);
    assert.equal((r.out.match(/FINGERPRINT=/g) || []).length, 1);
  } finally {
    fs.rmSync(apk, { force: true });
  }
});

test('araç: beklenen parmak izi uyuşmazsa KAPIVI KIRMIZI verir (exit 1)', { skip: !py && 'python3 yok' }, () => {
  const der = derCert();
  const apk = path.join(appRoot, '.tmp-imza-test-bad.apk');
  fs.writeFileSync(apk, fakeApk([{ id: 0x7109871a, data: der }]));
  try {
    const r = runTool(apk, KALICI);
    assert.equal(r.code, 1, 'yanlış anahtarla yayınlanan APK yayınlanmamalı');
    assert.match(r.out, /EŞLEŞMİYOR/);
  } finally {
    fs.rmSync(apk, { force: true });
  }
});

test('araç: imza bloğu olmayan dosyada sessiz geçmez (exit 1)', { skip: !py && 'python3 yok' }, () => {
  const apk = path.join(appRoot, '.tmp-imza-test-yok.apk');
  fs.writeFileSync(apk, Buffer.concat([Buffer.alloc(400, 0x20), Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(18)]));
  try {
    const r = runTool(apk, KALICI);
    assert.equal(r.code, 1);
    assert.match(r.out, /bulunamadı/);
  } finally {
    fs.rmSync(apk, { force: true });
  }
});

test('araç: beklenen değeri biçimden bağımsız kabul eder (küçük harf / iki noktasız)', { skip: !py && 'python3 yok' }, () => {
  const der = derCert();
  const beklenen = fp(der);
  const apk = path.join(appRoot, '.tmp-imza-test-fmt.apk');
  fs.writeFileSync(apk, fakeApk([{ id: 0x7109871a, data: der }]));
  try {
    const duz = beklenen.replaceAll(':', '').toLowerCase();
    const r = runTool(apk, duz);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /EŞLEŞİYOR/);
  } finally {
    fs.rmSync(apk, { force: true });
  }
});

/* ---------- depo gerçekliği: imza kimliği korunuyor mu ---------- */

test('depo: izlenen imza anahtarının sertifikası README’deki kalıcı kimlikle aynı', { skip: !py && 'python3 yok' }, (t) => {
  assert.ok(fs.existsSync(KEystore), 'borsam/imza/borsam.jks repoda izlenmeli (CI imzasız kalmasın)');
  assert.ok(fs.existsSync(PROPS), 'borsam/imza/imza.properties repoda izlenmeli');
  let out;
  try {
    const parola = fs.readFileSync(PROPS, 'utf8').match(/^parola=(.+)$/m)[1].trim();
    const cert = execFileSync('openssl', ['pkcs12', '-in', KEystore, '-passin', `pass:${parola}`, '-nokeys', '-clcerts'], {
      encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    });
    out = execFileSync('openssl', ['x509', '-noout', '-fingerprint', '-sha256'], {
      input: cert, encoding: 'utf8',
    });
  } catch {
    return t.skip('openssl bu ortamda PKCS12 okuyamadı');
  }
  const bulunan = out.replace(/^.*Fingerprint=/, '').trim().toUpperCase();
  assert.equal(bulunan, KALICI, 'İmza anahtarı değişmiş! Kurulu sürümlerin üzerine güncelleme kurulamaz.');
});

test('depo: kalıcı kimlik README ve dağıtım notlarında aynı yazıyor', () => {
  const docs = ['README.md', path.join('borsam', 'README.md'), 'SURUM-DAGITIMI.md']
    .map((f) => path.join(repoRoot, f))
    .filter((f) => fs.existsSync(f));
  assert.ok(docs.length > 0, 'belge bulunamadı');
  const belgelerde = new Set();
  for (const f of docs) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/((?:[0-9A-F]{2}:){31}[0-9A-F]{2})/g)) {
      belgelerde.add(m[1].toUpperCase());
    }
  }
  assert.ok(belgelerde.size > 0, 'belgelerde hiçbir sertifika parmak izi yok');
  assert.ok(belgelerde.has(KALICI), `kalıcı kimlik belgelerde yok: ${[...belgelerde].join(' | ')}`);
});
