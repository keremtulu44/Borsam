#!/usr/bin/env python3
"""Borsam imzalı APK üreteci — saf Python (Android SDK/Gradle gerekmez).

Taban APK'yı (son imzalı sürüm) yeniden paketler: `assets/public/` içeriğini yeni web
derlemesiyle değiştirir, AndroidManifest.xml içindeki versionCode/versionName alanlarını
yamar ve v1 (JAR) + v2 + v3 imzalarını spec'e uygun yazar:

  APK Signing Block = [u64 blok_boyu][ (u64 çift_boyu)(u32 id)(value) ... ]
                      [u64 blok_boyu]["APK Sig Block 42"]

Kullanım:
  python3 borsam/tools/apk_imzala.py --surum 13
  # --taban / --www / --imza / --cikti ile yollar değiştirilebilir
  # İmza parolası imza.properties içindedir; EKRANA/GÜNLÜĞE YAZILMAZ.

v7.5.0: sabit /tmp yolları ve gömülü sürüm numarası kaldırıldı; sürüm `--surum` ile verilir,
çıktı adı `borsam-v<versionCode>.apk` olur ve imza sonrası otomatik doğrulanır.
"""
import hashlib
import os
import re
import struct
import subprocess
import sys
import zipfile
import zlib

sys.path.insert(0, '/tmp/pytools')

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs7, pkcs12

import argparse
import glob

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))  # depo kökü
REFERENCE = os.environ.get('BORSAM_BASE_APK') or None
WWW = os.path.join(ROOT, 'borsam', 'www')
KEYSTORE = os.environ.get('BORSAM_KEYSTORE') or os.path.join(ROOT, 'borsam', 'imza', 'borsam.jks')
PROPS = os.environ.get('BORSAM_IMZA_PROPS') or os.path.join(ROOT, 'borsam', 'imza', 'imza.properties')
ALIAS = 'borsam'
OUT = None
VERSION_CODE = 13
VERSION_NAME = '13.0'
PKG = 'assets/public/'


def find_base_apk(explicit=None):
    """Taban APK: verilen yol → BORSAM_BASE_APK → depo kökü → google_drive/ (en yeni)."""
    if explicit and os.path.exists(explicit):
        return explicit
    if REFERENCE and os.path.exists(REFERENCE):
        return REFERENCE
    out_name = f'borsam-v{VERSION_CODE}.apk'
    skip = {os.path.abspath(OUT) if OUT else '', os.path.join(ROOT, out_name)}
    candidates = [
        p for p in sorted(
            glob.glob(os.path.join(ROOT, 'borsam-v*.apk')) + glob.glob(os.path.join(ROOT, 'google_drive', 'borsam-v*.apk')),
            key=lambda p: os.path.getmtime(p),
            reverse=True,
        ) if os.path.abspath(p) not in skip
    ]
    if not candidates:
        raise SystemExit('Taban APK bulunamadı: --taban <dosya> verin (imzalı son APK).')
    return candidates[0]


def version_name_for(code):
    """versionName, AndroidManifest içindeki alan boyu kadar olmalı (yama uzunluğu korur)."""
    return f'{code}.0'

V2_ID = 0x7109871A
V3_ID = 0xF05368C0
ALGO_256 = 0x0103
ALGO_512 = 0x0104
MIN_SDK = 24
MAX_SDK = 0x7FFFFFFF
CHUNK = 1024 * 1024


# ---------------------------------------------------------------- AXML (manifest)
def _pool(buf, pool_off):
    ctype, hsize, _csize = struct.unpack_from('<HHI', buf, pool_off)
    assert ctype == 0x0001
    count, _style, flags, strings_start, _ss = struct.unpack_from('<IIIII', buf, pool_off + 8)
    offsets = struct.unpack_from('<%dI' % count, buf, pool_off + hsize)
    return pool_off + strings_start, offsets, flags


def _read_str(buf, base, offsets, flags, idx):
    off = base + offsets[idx]
    if flags & 0x100:
        n = buf[off]
        if n & 0x80:
            n = ((n & 0x7F) << 8) | buf[off + 1]
            off += 2
        else:
            off += 1
        off += 2 if buf[off] & 0x80 else 1
        return bytes(buf[off:off + n]).decode('utf-8'), off
    n = struct.unpack_from('<H', buf, off)[0]
    off += 2
    if n & 0x8000:
        n = ((n & 0x7FFF) << 16) | struct.unpack_from('<H', buf, off)[0]
        off += 2
    return bytes(buf[off:off + n * 2]).decode('utf-16-le'), off


def _patch_str(buf, base, offsets, flags, idx, new):
    old, off = _read_str(buf, base, offsets, flags, idx)
    if flags & 0x100:
        old_b, new_b = old.encode('utf-8'), new.encode('utf-8')
    else:
        old_b, new_b = old.encode('utf-16-le'), new.encode('utf-16-le')
    assert len(old_b) == len(new_b), (old_b, new_b)
    buf[off:off + len(new_b)] = new_b
    return old


def patch_manifest(data, release=False):
    buf = bytearray(data)
    _t, fhsize, _fs = struct.unpack_from('<HHI', buf, 0)
    off = fhsize
    base = offsets = flags = None
    patched = {}
    while off < len(buf):
        ctype, _hsize, csize = struct.unpack_from('<HHI', buf, off)
        if not csize:
            break
        if ctype == 0x0001 and base is None:
            base, offsets, flags = _pool(buf, off)
        elif ctype == 0x0102:
            _ns, name_idx = struct.unpack_from('<II', buf, off + 0x10)
            name, _ = _read_str(buf, base, offsets, flags, name_idx)
            if name == 'manifest':
                a_start, a_size, a_count = struct.unpack_from('<HHH', buf, off + 0x18)
                for i in range(a_count):
                    a = off + 0x10 + a_start + i * a_size
                    _ans, a_name, a_raw = struct.unpack_from('<III', buf, a)
                    aname, _ = _read_str(buf, base, offsets, flags, a_name)
                    if aname == 'versionCode':
                        struct.pack_into('<I', buf, a + 16, VERSION_CODE)
                        patched['versionCode'] = VERSION_CODE
                    elif aname == 'versionName':
                        patched['versionName'] = (_patch_str(buf, base, offsets, flags, a_raw,
                                                             VERSION_NAME), VERSION_NAME)
            elif name == 'application' and release:
                # Debug taban APK'sında string havuzunu değiştirmeden typed
                # boolean değerini false yap; normal release'ta alan olmayabilir.
                a_start, a_size, a_count = struct.unpack_from('<HHH', buf, off + 0x18)
                for i in range(a_count):
                    a = off + 0x10 + a_start + i * a_size
                    _ans, a_name, _a_raw = struct.unpack_from('<III', buf, a)
                    aname, _ = _read_str(buf, base, offsets, flags, a_name)
                    if aname == 'debuggable':
                        _vsize, _res0, dtype = struct.unpack_from('<HBB', buf, a + 12)
                        value = struct.unpack_from('<I', buf, a + 16)[0]
                        if dtype != 0x12 or value not in (0, 0xFFFFFFFF):
                            raise ValueError('Beklenmeyen android:debuggable kaydı')
                        struct.pack_into('<I', buf, a + 16, 0)
                        patched['debuggable'] = 'false'
        off += csize
    assert 'versionCode' in patched and 'versionName' in patched, patched
    return bytes(buf), patched


# ---------------------------------------------------------------- ZIP
DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 25
DOS_TIME = 0


def build_zip(entries, out_path):
    buf = bytearray()
    central = []
    for name, data, method, ext_attr in entries:
        nb = name.encode('utf-8')
        if method == 8:
            co = zlib.compressobj(9, zlib.DEFLATED, -15)
            payload = co.compress(data) + co.flush()
        else:
            payload = data
        crc = zlib.crc32(data) & 0xFFFFFFFF
        align = 4096 if method == 0 else 4
        pad = (-(len(buf) + 30 + len(nb))) % align
        if pad and pad < 4:
            pad += align
        extra = struct.pack('<HH', 0xD935, pad - 4) + b'\x00' * (pad - 4) if pad else b''
        version = 20 if method == 8 else 10
        offset = len(buf)
        buf += struct.pack('<IHHHHHIIIHH', 0x04034B50, version, 0, method,
                           DOS_TIME, DOS_DATE, crc, len(payload), len(data),
                           len(nb), len(extra))
        buf += nb + extra + payload
        central.append(struct.pack('<IHHHHHHIIIHHHHHII', 0x02014B50, 20, version, 0,
                                   method, DOS_TIME, DOS_DATE, crc, len(payload),
                                   len(data), len(nb), 0, 0, 0, 0, ext_attr, offset) + nb)
    cd_off = len(buf)
    buf += b''.join(central)
    cd_size = len(buf) - cd_off
    buf += struct.pack('<IHHHHIIH', 0x06054B50, 0, 0, len(entries), len(entries),
                       cd_size, cd_off, 0)
    with open(out_path, 'wb') as fh:
        fh.write(buf)
    return bytes(buf)


# ---------------------------------------------------------------- v1 (JAR) imzası
def _wrap(line: bytes) -> bytes:
    """JAR manifest satırları 72 baytı geçemez; devam satırı tek boşlukla başlar."""
    out = []
    first = True
    while line:
        limit = 72 if first else 71
        out.append((b'' if first else b' ') + line[:limit])
        line = line[limit:]
        first = False
    return b'\r\n'.join(out) + b'\r\n'


def jar_manifest(entries, key, cert):
    header = b'Manifest-Version: 1.0\r\nCreated-By: 1.0 (Android SignApk)\r\n'
    sections = {}
    for name, data in entries:
        digest = hashlib.sha256(data).digest()
        import base64
        # her bölüm boş satırla ayrılır (JAR manifest kuralı)
        sec = _wrap(b'Name: ' + name.encode('utf-8')) + \
              _wrap(b'SHA-256-Digest: ' + base64.b64encode(digest)) + b'\r\n'
        sections[name] = sec
    manifest = header + b'\r\n' + b''.join(sections.values())
    return manifest, sections


def jar_signature(manifest, sections, key, cert):
    import base64
    sf = b'Signature-Version: 1.0\r\nCreated-By: 1.0 (Android SignApk)\r\n' + \
         _wrap(b'SHA-256-Digest-Manifest: ' + base64.b64encode(hashlib.sha256(manifest).digest())) + \
         b'\r\n'
    for name, sec in sections.items():
        sf += _wrap(b'Name: ' + name.encode('utf-8')) + \
              _wrap(b'SHA-256-Digest: ' + base64.b64encode(hashlib.sha256(sec).digest())) + b'\r\n'
    block = pkcs7.PKCS7SignatureBuilder().set_data(sf).add_signer(
        cert, key, hashes.SHA256()).sign(
        serialization.Encoding.DER,
        [pkcs7.PKCS7Options.NoAttributes, pkcs7.PKCS7Options.Binary])
    return sf, block


# ---------------------------------------------------------------- v2 / v3
def lp(b):
    return struct.pack('<I', len(b)) + b


def digest_for(regions, hasher):
    digs = []
    for region in regions:
        for i in range(0, len(region), CHUNK):
            c = region[i:i + CHUNK]
            digs.append(hasher(b'\xa5' + struct.pack('<I', len(c)) + c).digest())
    return hasher(b'\x5a' + struct.pack('<I', len(digs)) + b''.join(digs)).digest()


def signing_block(pairs):
    body = b''
    for pid, value in pairs:
        body += struct.pack('<QI', 4 + len(value), pid) + value
    size = len(body) + 8 + 16
    return struct.pack('<Q', size) + body + struct.pack('<Q', size) + b'APK Sig Block 42'


def sign_apk(src, dst, key, cert_der, cert):
    data = open(src, 'rb').read()
    eocd_off = data.rfind(b'PK\x05\x06')
    cd_size, cd_off = struct.unpack_from('<II', data, eocd_off + 12)
    regions = (data[:cd_off], data[cd_off:cd_off + cd_size], _eocd_patched(data[eocd_off:], cd_off))
    d256 = digest_for(regions, hashlib.sha256)
    d512 = digest_for(regions, hashlib.sha512)

    digests = lp(struct.pack('<I', ALGO_256) + lp(d256)) + \
              lp(struct.pack('<I', ALGO_512) + lp(d512))
    certs = lp(cert_der)
    pubkey = key.public_key().public_bytes(serialization.Encoding.DER,
                                          serialization.PublicFormat.SubjectPublicKeyInfo)
    sigs = lp(struct.pack('<I', ALGO_256) + lp(key.sign(
               lp(digests) + lp(certs) + lp(b''), padding.PKCS1v15(), hashes.SHA256()))) + \
           lp(struct.pack('<I', ALGO_512) + lp(key.sign(
               lp(digests) + lp(certs) + lp(b''), padding.PKCS1v15(), hashes.SHA512())))

    # v2: signed_data = digests + certs + additional attributes
    content2 = lp(digests) + lp(certs) + lp(b'')
    sig2 = lp(struct.pack('<I', ALGO_256) + lp(key.sign(content2, padding.PKCS1v15(), hashes.SHA256()))) + \
           lp(struct.pack('<I', ALGO_512) + lp(key.sign(content2, padding.PKCS1v15(), hashes.SHA512())))
    signer2 = lp(lp(content2) + lp(sig2) + lp(pubkey))
    v2_value = lp(signer2)

    # v3: signed_data = digests + certs + minSdk + maxSdk + additional attributes
    sdk = struct.pack('<II', MIN_SDK, MAX_SDK)
    content3 = lp(digests) + lp(certs) + sdk + lp(b'')
    sig3 = lp(struct.pack('<I', ALGO_256) + lp(key.sign(content3, padding.PKCS1v15(), hashes.SHA256()))) + \
           lp(struct.pack('<I', ALGO_512) + lp(key.sign(content3, padding.PKCS1v15(), hashes.SHA512())))
    signer3 = lp(lp(content3) + sdk + lp(sig3) + lp(pubkey))
    v3_value = lp(signer3)

    block = signing_block([(V2_ID, v2_value), (V3_ID, v3_value)])
    eocd_final = bytearray(_eocd_patched(data[eocd_off:], cd_off + len(block)))
    out = data[:cd_off] + block + data[cd_off:cd_off + cd_size] + bytes(eocd_final)
    with open(dst, 'wb') as fh:
        fh.write(out)
    return d256, len(block)


def _eocd_patched(eocd_bytes, cd_offset):
    e = bytearray(eocd_bytes)
    struct.pack_into('<I', e, 16, cd_offset)
    return bytes(e)


# ---------------------------------------------------------------- main
def load_key():
    password = None
    with open(PROPS, encoding='utf-8') as fh:
        for line in fh:
            if line.strip().startswith('parola='):
                password = line.split('=', 1)[1].strip()
    if not password:
        raise SystemExit('imza.properties içinde parola= bulunamadı')
    with open(KEYSTORE, 'rb') as fh:
        magic = fh.read(4)
    # Kalıcı keystore PKCS12'dir (ilk byte 0x30, DER SEQUENCE): keytool'a gerek
    # olmadan doğrudan yükle. JKS (0xFEEDFEED) ise keytool ile geçici .p12'ye çevir.
    if magic[:1] == b'\x30':
        with open(KEYSTORE, 'rb') as fh:
            key, cert, _ = pkcs12.load_key_and_certificates(
                fh.read(), password.encode('utf-8'))
        return key, cert
    p12 = '/tmp/borsam-sign.p12'
    if os.path.exists(p12):
        os.remove(p12)
    import jdk4py
    subprocess.run([os.path.join(jdk4py.JAVA_HOME, 'bin', 'keytool'), '-importkeystore',
                    '-noprompt', '-srckeystore', KEYSTORE, '-srcstorepass', password,
                    '-srcalias', ALIAS, '-srcstoretype', 'JKS', '-destkeystore', p12,
                    '-deststorepass', 'borsam123', '-destkeypass', 'borsam123',
                    '-deststoretype', 'PKCS12'], check=True, capture_output=True)
    with open(p12, 'rb') as fh:
        key, cert, _ = pkcs12.load_key_and_certificates(fh.read(), b'borsam123')
    return key, cert


def main():
    global REFERENCE, WWW, KEYSTORE, PROPS, OUT, VERSION_CODE, VERSION_NAME
    ap = argparse.ArgumentParser(description='Borsam imzalı APK üret (saf Python imzalayıcı).')
    ap.add_argument('--surum', type=int, required=True, help='versionCode (ör. 13). versionName=<surum>.0 olur.')
    ap.add_argument('--taban', help='Taban (son imzalı) APK yolu')
    ap.add_argument('--www', default=WWW, help='Web derleme çıktısı (varsayılan borsam/www)')
    ap.add_argument('--imza', default=KEYSTORE, help='borsam.jks yolu')
    ap.add_argument('--props', default=PROPS, help='imza.properties yolu')
    ap.add_argument('--cikti', help='Çıktı APK (varsayılan depo kökü/borsam-v<surum>.apk)')
    ap.add_argument('--release', action='store_true',
                    help='Debug taban APK’sındaki android:debuggable=true değerini false yap')
    args = ap.parse_args()

    VERSION_CODE = int(args.surum)
    VERSION_NAME = version_name_for(VERSION_CODE)
    REFERENCE = find_base_apk(args.taban)
    WWW = os.path.abspath(args.www)
    KEYSTORE = os.path.abspath(args.imza)
    PROPS = os.path.abspath(args.props)
    OUT = os.path.abspath(args.cikti or os.path.join(ROOT, f'borsam-v{VERSION_CODE}.apk'))
    for path, label in ((WWW, 'web derlemesi'), (KEYSTORE, 'keystore'), (PROPS, 'imza.properties')):
        if not os.path.exists(path):
            raise SystemExit(f'{label} bulunamadı: {path}')
    print(f'taban={os.path.basename(REFERENCE)} sürüm={VERSION_CODE} ({VERSION_NAME}) çıktı={os.path.basename(OUT)}')

    key, cert = load_key()
    cert_der = cert.public_bytes(serialization.Encoding.DER)

    ref = zipfile.ZipFile(REFERENCE)
    assets = {}
    for root, _d, files in os.walk(WWW):
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, WWW).replace(os.sep, '/')
            with open(full, 'rb') as fh:
                assets[PKG + rel] = fh.read()

    entries, dropped = [], []
    for info in ref.infolist():
        name = info.filename
        if name.endswith('/') or name.startswith(PKG):
            continue
        if name.startswith('META-INF/') and (name == 'META-INF/MANIFEST.MF' or
                                             name.endswith(('.RSA', '.DSA', '.EC', '.SF'))):
            dropped.append(name)
            continue
        data = ref.read(name)
        if name == 'AndroidManifest.xml':
            data, patched = patch_manifest(data, release=args.release)
            print('manifest:', patched)
        entries.append((name, data, info.compress_type, info.external_attr))
    print('eski imzalar atıldı:', dropped)
    for name, data in sorted(assets.items()):
        entries.append((name, data, 8, 0o644 << 16))
    print('web dosyası:', len(assets))

    # v1 imzası: MANIFEST.MF/SF/RSA zip içine girer, sonra v2/v3 hesaplanır
    manifest, sections = jar_manifest([(n, d) for n, d, _m, _e in entries], key, cert)
    sf, rsa = jar_signature(manifest, sections, key, cert)
    for name, blob in (('META-INF/MANIFEST.MF', manifest),
                       ('META-INF/BORSAM.SF', sf),
                       ('META-INF/BORSAM.RSA', rsa)):
        entries.append((name, blob, 8, 0o644 << 16))

    unsigned = f'/tmp/borsam-v{VERSION_CODE}-unsigned.apk'
    build_zip(entries, unsigned)
    print('paket:', os.path.getsize(unsigned), 'bayt, girdi:', len(entries))

    d256, block_len = sign_apk(unsigned, OUT, key, cert_der, cert)
    print('imzalandı ->', OUT, os.path.getsize(OUT), 'bayt (blok', block_len, ')')
    print('v2 digest:', d256.hex())
    verify(OUT)


def _digest_for(unfolded, name):
    """Manifest içinde `Name: <dosya>` bölümünün SHA-256-Digest değerini döndürür."""
    import base64  # noqa: F401  (okunabilirlik)
    started = False
    for line in unfolded:
        if line.startswith('Name: '):
            started = line[6:].strip() == name
            continue
        if started and line.startswith('SHA-256-Digest: '):
            return line[len('SHA-256-Digest: '):].strip()
    return None


def verify(path):
    """İmza ve sürüm alanlarını dosyadan yeniden okuyarak doğrular (iddia değil kanıt)."""
    import base64
    z = zipfile.ZipFile(path)
    mf = z.read('META-INF/MANIFEST.MF').decode('utf-8', 'replace')
    ok = bad = missing = 0
    # JAR manifest: 72 baytta satır katlanır (devam satırı tek boşlukla başlar) → önce aç.
    unfolded, cur = [], ''
    for line in mf.splitlines():
        if line.startswith(' '):
            cur += line[1:]
        else:
            if cur:
                unfolded.append(cur)
            cur = line
    if cur:
        unfolded.append(cur)
    for line in unfolded:
        if not line.startswith('Name: '):
            continue
        name = line[6:].strip()
        try:
            raw_item = z.read(name)
        except KeyError:
            missing += 1
            continue
        want = _digest_for(unfolded, name)
        got = base64.b64encode(hashlib.sha256(raw_item).digest()).decode()
        if want and got == want:
            ok += 1
        else:
            bad += 1
    raw = open(path, 'rb').read()
    has_v2 = struct.pack('<I', V2_ID) in raw and b'APK Sig Block 42' in raw
    man = z.read('AndroidManifest.xml')
    buf = bytearray(man)
    _t, fhsize, _fs = struct.unpack_from('<HHI', buf, 0)
    off = fhsize
    base = offsets = flags = None
    found = {}
    while off < len(buf):
        ctype, _hsize, csize = struct.unpack_from('<HHI', buf, off)
        if not csize:
            break
        if ctype == 0x0001 and base is None:
            base, offsets, flags = _pool(buf, off)
        elif ctype == 0x0102:
            _ns, name_idx = struct.unpack_from('<II', buf, off + 0x10)
            nm, _ = _read_str(buf, base, offsets, flags, name_idx)
            if nm == 'manifest':
                a_start, a_size, a_count = struct.unpack_from('<HHH', buf, off + 0x18)
                for i in range(a_count):
                    a = off + 0x10 + a_start + i * a_size
                    _ans, a_name, a_raw = struct.unpack_from('<III', buf, a)
                    aname, _ = _read_str(buf, base, offsets, flags, a_name)
                    if aname == 'versionCode':
                        found['versionCode'] = struct.unpack_from('<I', buf, a + 16)[0]
                    elif aname == 'versionName':
                        found['versionName'] = _read_str(buf, base, offsets, flags, a_raw)[0]
        off += csize
    print('DOĞRULAMA: v1 bölüm ok=%d uyuşmazlık=%d eksik=%d · v2 blok=%s · %s'
          % (ok, bad, missing, has_v2, found))
    if bad or missing or not has_v2 or found.get('versionCode') != VERSION_CODE or found.get('versionName') != VERSION_NAME:
        raise SystemExit('DOĞRULAMA BAŞARISIZ')


if __name__ == '__main__':
    main()
