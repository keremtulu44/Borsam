# Borsam 7.9.1 (build 23) — APK bu klasörde değil, neden?

APK GitHub Actions'ta imzalı olarak üretildi; bu derleme/dağıtım ortamının ağ izin
listesi GitHub'ın asset sunucusuna izin vermediği için dosyanın kendisi Drive'a
kopyalanamadı. Binary'nin tek kaynağı GitHub Release (dağıtım kuralı zaten Release'i
esas alır; Drive'daki pinned `borsam-v13.apk` dosyası tarihsel olarak kaldı).

**İndir:** https://github.com/keremtulu44/Borsam/releases/tag/v7.9.1
· doğrudan: https://github.com/keremtulu44/Borsam/releases/download/v7.9.1/borsam-v23.apk

| alan | değer |
|---|---|
| sürüm / build | 7.9.1 / 23 |
| boyut | 5.589.468 bayt |
| sha256 | `c8cccd73c5c56040edda0758b8b59c682c54a6dfdb451e021961755ba5172814` |
| md5 | `0b315dbb69a8285b1cc3bc3ad98b8dc5` |
| imza sertifikası SHA-256 | DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7 |
| güncelleme | kurulu build 17–22'nin **üstüne** kurulur (aynı anahtar) |

Bu klasördeki zip'ler: `borsam-v7.9.1-kaynak.zip`, `borsam-worker-7.9.1.zip`.
Eski `borsam-imza.zip\** ESKİ anahtarı (build ≤17, 3D:E1:BF:A1:…:88:F0) içerir — kalıcı
imza kimliği değildir, tarihsel yedek olarak bırakılmıştır.
