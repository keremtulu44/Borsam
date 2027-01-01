#!/usr/bin/env python3
"""APK imza sertifikasının SHA-256 parmak izini (bağımlılıksız) okur.

Neden kendi çözümlememiz? `apksigner --print-certs` sürüme göre etiket ve BİÇİM
değiştiriyor (build-tools 35+: `certificate SHA-256 digest: <küçük harf, iki noktasız>`),
CI kapısında bu yüzden yanlış "eşleşmiyor" sonucu doğabiliyordu. Bu betik APK
İmzalama Bloğu'nu (v2/v3/v3.1) doğrudan çözümler, sertifikayı DER olarak çıkarır ve
her zaman aynı biçimde yazar: BÜYÜK HARF + iki nokta grupları.

Kullanım:
    python3 borsam/tools/apk_imza_dogrula.py yolda.apk
    python3 borsam/tools/apk_imza_dogrula.py yolda.apk --beklenen DC:FA:74:86:...
Çıkış: 0 = parmak izi okundu (ve --beklenen verilmişse eşleşiyor), 1 = okunamadı/uymuyor.
"""
from __future__ import annotations

import hashlib
import re
import struct
import sys

MAGIC = b"APK Sig Block 42"
BLOCK_IDS = {0x7109871A: "v2", 0xF05368C0: "v3", 0x1B93AD61: "v3.1"}
# Sertifika DER'i: SEQUENCE { SEQUENCE tbsCertificate, ... } → 30 82 xx xx 30 81/82
ASN_SEQ = b"\x30\x82"


def normalize(fp: str) -> str:
    """Parmak izini 'AABBCC...' → 'AA:BB:CC' biçimine getirir; geçersizse '' döner."""
    hexes = re.sub(r"[^0-9a-fA-F]", "", fp or "").upper()
    if len(hexes) != 64:
        return ""
    return ":".join(hexes[i:i + 2] for i in range(0, 64, 2))


def _der_cert_at(data: bytes, i: int):
    """data[i:] bir X.509 DER sertifikasıysa (i, uzunluk) döner, değilse None."""
    if i + 4 > len(data) or data[i:i + 2] != ASN_SEQ:
        return None
    total = struct.unpack(">H", data[i + 2:i + 4])[0] + 4
    if not (300 < total <= 8000) or i + total > len(data):
        return None
    inner = data[i + 4:i + 6]
    if inner[:1] != b"\x30":
        return None
    # tbs + imza algoritımı + anahtar bilgisi okunabilir uzunlukta olmalı
    if b"Borsam" not in data[i:i + total]:
        return None
    return i, total


def signing_certs(apk_path: str):
    """APK imzalama bloğundan DER sertifikalarını [(şema, der_bytes)] olarak verir."""
    raw = open(apk_path, "rb").read()
    magic = raw.rfind(MAGIC)
    if magic < 0:
        return [], "APK İmzalama Bloğu bulunamadı (v2/v3 yok)"
    block_size = struct.unpack_from("<Q", raw, magic - 8)[0]
    start, pairs_end = magic + 8 - block_size, magic - 8
    if start < 0 or pairs_end <= start:
        return [], "imza bloğu başlangıcı çözümlenemedi"
    block = raw[start:pairs_end]

    certs = []
    o = 8  # ilk uint64 = blok boyutu
    while o + 8 <= len(block):
        ln = struct.unpack_from("<Q", block, o)[0]
        bid = struct.unpack_from("<I", block, o + 8)[0]
        payload = block[o + 12:o + 8 + ln]
        o += 8 + ln
        name = BLOCK_IDS.get(bid)
        if name is None:
            continue
        found = _certs_in(payload)
        if found:
            certs.extend((name, der) for der in found)
    if not certs:  # yapı çözümlenemezse bloğun tamamında DER ara
        certs.extend(("blok", der) for der in _certs_in(block))
    return certs, "ok"


def _certs_in(payload: bytes):
    out, i, seen = [], 0, set()
    while True:
        i = payload.find(ASN_SEQ, i)
        if i < 0:
            break
        hit = _der_cert_at(payload, i)
        if hit:
            der = payload[hit[0]:hit[0] + hit[1]]
            if der not in seen:
                seen.add(der)
                out.append(der)
            i = hit[0] + hit[1]
        else:
            i += 1
    return out


def main(argv):
    args = [a for a in argv[1:] if not a.startswith("--")]
    beklenen = ""
    for a in argv[1:]:
        if a.startswith("--beklenen"):
            beklenen = a.split("=", 1)[1] if "=" in a else ""
    if not args:
        print("kullanım: apk_imza_dogrula.py <apk> [--beklenen FP]", file=sys.stderr)
        return 2
    apk = args[0]
    if beklenen == "" and len(args) > 1:
        beklenen = args[1]

    certs, msg = signing_certs(apk)
    if not certs:
        print(f"HATA: {msg}", file=sys.stderr)
        return 1

    fps = []
    for scheme, der in certs:
        fp = normalize(hashlib.sha256(der).hexdigest())
        fps.append(fp)
        print(f"{scheme} imza sertifikası SHA-256: {fp}")
    uniq = sorted(set(fps))
    # ASCII-etiket de basılır: CI'ta sed/grep yerel adından (İ/ı) etkilenmesin.
    print("PARMAK_İZİ=" + uniq[0])
    print("FINGERPRINT=" + uniq[0])

    if beklenen:
        exp = normalize(beklenen)
        if not exp:
            print(f"HATA: --beklenen geçerli bir SHA-256 değil: {beklenen}", file=sys.stderr)
            return 2
        if uniq == [exp]:
            print(f"EŞLEŞİYOR: {exp}")
            return 0
        print(f"EŞLEŞMİYOR: beklenen {exp} · bulunan {' / '.join(uniq)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
