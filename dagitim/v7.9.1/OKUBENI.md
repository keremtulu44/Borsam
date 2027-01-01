# Borsam 7.9.1 (build 23) — yayın paketi

Bu klasör **git içinde** durur; aynı dosyalar Google Drive klasöründe de vardır
(`1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR`). Kural: her sürüm **GitHub + Drive** çift kayıt.

| Dosya | Durum |
|---|---|
| `borsam-v7.9.1-kaynak.zip` | var |
| `borsam-worker-7.9.1.zip` | var |
| `borsam-v23.apk` | yok |
| `SHA256SUMS.txt` | sha256 + md5 |

İmza kimliği (kurulu sürümle aynı olmalı): `CN=Borsam`, sha256 parmak izi
`DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7`.

## APK eksikse
```bash
# APK'yı repo köküne koyup yeniden çalıştır
cp /indirilen/borsam-v23.apk . && bash scripts/yayinla.sh --surumle
```
GitHub Release asset yüklemesi bu ortamda `uploads.github.com` kapalı olduğu için
denenir ama başarısız olabilir; asıl kopya **git içindeki bu klasördür**.

## APK (build 23) — nerede ve nasıl doğrulanır
- İndirme: https://github.com/keremtulu44/Borsam/releases/download/v7.9.1/borsam-v23.apk
- Boyut: 5.589.468 bayt · sha256 `c8cccd73c5c56040edda0758b8b59c682c54a6dfdb451e021961755ba5172814` · md5 `0b315dbb69a8285b1cc3bc3ad98b8dc5`
- İmza sertifikası (v2+v3) SHA-256: `DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7` → kurulu build 17–22 ile aynı anahtar;
  **kaldır/kur gerekmez**, `adb install -r` veya dosya yöneticisiyle güncelleme yeterlidir.
- Bu klasörde APK yok: derleme GitHub Actions'ta yapıldı, APK dosyası bu çalışma
  ortamının ağ izin listesinden indirilemiyor. İndirdikten sonra yerel doğrulama:
  `python3 borsam/tools/apk_imza_dogrula.py borsam-v23.apk --beklenen DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7`
