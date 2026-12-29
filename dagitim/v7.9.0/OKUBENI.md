# Borsam 7.9.0 (build 22) — yayın paketi

Bu klasör **git içinde** durur; aynı dosyalar Google Drive klasöründe de vardır
(`1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR`). Kural: her sürüm **GitHub + Drive** çift kayıt.

| Dosya | Durum |
|---|---|
| `borsam-v7.9.0-kaynak.zip` | var |
| `borsam-worker-7.9.0.zip` | var |
| `borsam-v22.apk` | var |
| `SHA256SUMS.txt` | sha256 + md5 |

İmza kimliği (kurulu sürümle aynı olmalı): `CN=Borsam`, sha256 parmak izi
`DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7`.

## APK eksikse
```bash
# APK'yı repo köküne koyup yeniden çalıştır
cp /indirilen/borsam-v22.apk . && bash scripts/yayinla.sh --surumle
```
GitHub Release asset yüklemesi bu ortamda `uploads.github.com` kapalı olduğu için
denenir ama başarısız olabilir; asıl kopya **git içindeki bu klasördür**.
