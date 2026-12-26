# Borsam 7.5.1 (build 14) — yayın paketi

Bu klasör **git içinde** durur; aynı dosyalar Google Drive klasöründe de vardır
(`1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR`). Kural: her sürüm **GitHub + Drive** çift kayıt.

| Dosya | Durum |
|---|---|
| `borsam-v7.5.1-kaynak.zip` | var |
| `borsam-worker-7.5.1.zip` | var |
| `borsam-v14.apk` | var |
| `SHA256SUMS.txt` | sha256 + md5 |

İmza kimliği (kurulu sürümle aynı olmalı): `CN=Borsam`, sha256 parmak izi
`3D:E1:BF:A1:01:49:D0:EA:55:78:BB:4C:B1:16:C2:2A:D6:B3:03:58:7E:65:7F:17:F3:7B:61:CA:26:13:88:F0`.

## APK eksikse
```bash
# APK'yı repo köküne koyup yeniden çalıştır
cp /indirilen/borsam-v14.apk . && bash scripts/yayinla.sh --surumle
```
GitHub Release asset yüklemesi bu ortamda `uploads.github.com` kapalı olduğu için
denenir ama başarısız olabilir; asıl kopya **git içindeki bu klasördür**.
