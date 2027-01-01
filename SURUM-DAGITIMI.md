# Borsam Sürüm Dağıtımı — GitHub + Drive (çift kayıt kuralı)

Her sürüm **iki yerde birden** yayınlanır. Drive'a yükleyip GitHub'ı atlamak yasak; GitHub'a tag/asset koyup Drive'ı atlamak da yasak.

> Not: Aşağıdaki `13` / `7.5.0` değerleri eski yayın örnekleridir; güncel kimlik için yukarıdaki tablo ve `src/lib/version.js` esas alınır.

## 1. Sürüm kimliği
Tek kaynak: `src/lib/version.js` (worker) + `borsam/src/version.js` (uygulama) + iki `package.json`.

| Alan | Şu anki değer |
|---|---|
| Sürüm | `7.9.3` |
| Build (versionCode) | `25` |
| Şema | `2026-12-26.v7` |
| Ajan sözleşmesi | `2026-12-27.1` (`/contract.json`, `shared/approval-contract.js`) |
| Skor profili | `full-v2` (legacy `full-v1`) |

Sürüm yükseltirken bu 4 dosya **birlikte** güncellenir; `CHANGELOG` kaydı zorunludur (kaldırma/yeniden adlandırma varsa `deprecated` + şema artışı + changelog).

## 2. Yerel derleme
```bash
# worker testleri
npm test

# uygulama testleri + çizim görsel doğrulaması (gerçek canvas)
cd borsam && npm ci && npm test

# web paketi
cd borsam && npm run build                       # -> borsam/www
rm -rf android/app/src/main/assets/public/* && mkdir -p android/app/src/main/assets/public
cp -a www/. android/app/src/main/assets/public/  # cap sync yerine doğrudan kopya

# imzalı APK (saf Python imzalayıcı, Android SDK/Gradle gerekmez)
cd .. && python3 -m venv /tmp/venv && /tmp/venv/bin/pip install cryptography jdk4py androguard
/tmp/venv/bin/python borsam/tools/apk_imzala.py --surum 13 --taban borsam-v12.apk
#   -> borsam-v13.apk (versionCode 13, versionName 13.0)
```
`apk_imzala.py` son imzalı APK'yı taban alır, `assets/public/` içeriğini yeni derlemeyle değiştirir,
`AndroidManifest.xml` içindeki `versionCode`/`versionName` alanlarını yamalar (alan boyu korunur →
`13.0` gibi 4 karakterli isim gerekir) ve v1 (JAR MANIFEST/SF/RSA) + v2 + v3 imzalarını yazar.
Bitişte kendi doğrulamasını yapar: v1 bölüm sayımı (uyuşmazlık 0), v2 blok varlığı, manifest sürümü.
Üretim **deterministiktir**: aynı girdi + aynı taban → aynı sha256.

> **Taban APK kuralı:** `--taban` verilmezse betik depo kökünde/`google_drive/` altında en yeni
> `borsam-v*.apk` dosyasını seçer ve **çıktı adını (`borsam-v<surum>.apk`) adaylardan çıkarır** —
> böylece kendi ürettiği dosyayı taban sanmaz.

## 3. Yayınla (tek komut)
```bash
bash scripts/yayinla.sh --surumle            # APK repo kökündeyse onu da pakete katar
bash scripts/yayinla.sh --cihaz-yok --surumle # APK yoksa yalnız zip'ler
bash scripts/yayinla.sh --asset-dene         # GitHub Release asset yüklemesini de dene
```
Betik sırayla:
1. sürüm kimliğini okur (`7.9.1` / `23` / `2026-12-26.v7`),
2. `dagitim/v<ver>/` altında iki zip üretir (`borsam-v<ver>-kaynak.zip`, `borsam-worker-<ver>.zip`) ve varsa APK'yı kopyalar,
3. `SHA256SUMS.txt` (sha256 + md5) ve `OKUBENI.md` yazar,
4. **git'e ekleyip commit + push eder** (`git add -f dagitim/v<ver>`) — GitHub'daki asıl kopya budur,
5. `v<ver>` etiketini/Release'i oluşturur ve sürüm notlarını depo içindeki yollara bağlar,
6. `--asset-dene` verilirse `gh release upload` ile asset yüklemeyi dener,
7. Drive dosya kimliklerini ekrana basar.

### Önemli ağ kısıtı
Bu çalışma ortamında **`uploads.github.com` kapalı**; GitHub Release asset yüklemesi `EOF` ile düşer (`api.github.com` ve `github.com` açık). Bu yüzden ikili dosyaların GitHub'daki güvenilir kopyası **depo içindeki `dagitim/v<ver>/` klasörüdür**. Kısıt kalkarsa `--asset-dene` aynı dosyaları release'e de yükler; iki yol birbirini bozmaz.

APK sonradan eklenecekse:
```bash
cp /indirilen/borsam-v13.apk .        # repo kökü
bash scripts/yayinla.sh --surumle     # -> dagitim/v7.5.0/borsam-v13.apk + commit/push
```

## 4. Doğrulama (yayın sonrası zorunlu)
```bash
gh release view v7.5.0 --json assets --jq '.assets[] | {name, size}'
sha256sum borsam-v13.apk    # beklenen: e1acc3a8a0d3366fb6659054c95b5621f3b630520fdf9901837d06f507bbb0c8
```

Bağımsız imza/sürüm doğrulaması (androguard; `apksigner` gerekmez):
```python
# /tmp/venv/bin/python dogrula.py
from loguru import logger; logger.remove()
from androguard.core.apk import APK
import hashlib
a = APK('borsam-v13.apk')
print('paket:', a.get_package(), '| versionCode:', a.get_androidversion_code(),
      '| versionName:', a.get_androidversion_name())
print('v1:', a.is_signed_v1(), 'v2:', a.is_signed_v2(), 'v3:', a.is_signed_v3())
der = a.get_certificates_der_v2()[0]
h = hashlib.sha256(der).hexdigest().upper()
print('sertifika SHA-256:', ':'.join(h[i:i + 2] for i in range(0, 64, 2)))
```

Beklenen çıktı (v7.5.0 / build 13):

| Kontrol | Beklenen |
|---|---|
| paket | `tr.borsam.app` |
| versionCode / versionName | `13` / `13.0` |
| v1 / v2 / v3 | `True / True / True` |
| sertifika SHA-256 | `3D:E1:BF:A1:01:49:D0:EA:55:78:BB:4C:B1:16:C2:2A:D6:B3:03:58:7E:65:7F:17:F3:7B:61:CA:26:13:88:F0` (build ≤17; build 18'den itibaren `DC:FA:74:86:D2:91:70…`) |
| sha256 (dosya) | `e1acc3a8a0d3366fb6659054c95b5621f3b630520fdf9901837d06f507bbb0c8` |

`apk_imzala.py` kendi v1 digest sayımını da yapar (`uyuşmazlık=0`), ancak yayın kapısı olarak
**yukarıdaki bağımsız kontrol** esas alınır. İmza sertifikası bir önceki sürümle **aynı** olmalıdır,
aksi halde telefonda güncelleme kurulamaz.

Pakete doğru web derlemesi girdi mi: `assets/public/assets/index-*.js` içinde `7.5.0`, `2026-12-25.v5`
ve `Ajan Konsolu` dizeleri bulunmalı, eski sürüm dizeleri (`7.4.0`) bulunmamalıdır.

## 5. Drive tarafı
| Dosya | Drive kimliği |
|---|---|
| `borsam-v13.apk` | `1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8` (v13 içeriği yüklendi, 5.279.059 bayt) |
| `borsam-v7.5.0-kaynak.zip` | `1cIazpxjrntxjWqJh44iHnkKdS9KS68kT` (374.496 bayt, sha256 `cea1cb0d…3c41`) |
| `borsam-worker-7.5.0.zip` | `1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2` (115.218 bayt, sha256 `7cc64006…4983`) |
| klasör | `1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR` |

Drive güncellemesi MCP bağlayıcısıyla (`update_file`, `file_path` + `name`) yapılır; aynı kimlikler korunur, yeni dosya oluşturulmaz.

## 6. Worker deploy / preview (elle)
Bu ortamda Cloudflare kimliği yok; yayın sonrası deploy kullanıcı tarafında:
```bash
npm run cf:check               # config testi + canlı deploy olmayan dry-run
npx wrangler preview --name SENIN_DALIN --ignore-base-config
npx wrangler preview secret put MCP_TOKEN --name SENIN_DALIN
npx wrangler deploy            # MCP_TOKEN / READONLY_TOKEN secret olarak tanımlı olmalı
python3 regression.py --tag fix   # canlı uçta 0 FAIL hedefi
```
Worker arşivi `src/` + `shared/` + kök `package*.json` + `wrangler.toml` içerir;
`shared/approval-contract.js` ve `shared/alert-contract.js` Worker importları için zorunludur.
`scripts/yayinla.sh --cihaz-yok` varsayılan olarak yalnız yerel paket üretir; GitHub Release
yalnız `--surumle` veya açık `--asset-dene` ile çalıştırılır.
## 2027-01-01 · v7.9.3 (build 25) — buton ve açılış kararlılığı

- `v7.9.3` etiketi push'uyla `.github/workflows/apk-release.yml` imzalı `assembleRelease` çalıştırır; `APK SHA-256`, MD5 ve kalıcı imza parmak izi kontrol edilir.
- Bu sürümde native zamanlayıcı alıcısı, buton state değişimleri ve async hata toast'ları düzeltilmiştir.
- Önceki `v7.9.2` / build 24 etiketi ve release asset'i üzerine yazılmaz.

## 2027-01-01 · v7.9.1 (build 23) imzalı release — gerçek yol

- Bu oturumun token'ı `workflow_dispatch`'e izin vermiyor (HTTP 403, Actions write yok) ve
  `release: published` olayı iş akışı dosyasını **varsayılan daldan** (`main`) okur; yayın
  akışı bu dal'da olduğu için orada yoktur.
- Kurulan yol: **`v*` etiketi push'la** → `.github/workflows/apk-release.yml`:
  `versionCode` = `src/lib/version.js → APP_BUILD`, `assembleRelease` (repodaki `borsam/imza`),
  **imza kimliği doğrulaması** (`borsam/tools/apk_imza_dogrula.py`; uyuşmazsa koşu kırmızı),
  artifact + Release asset (`borsam-v<build>.apk`, `borsam-v<build>.apk.sha256md5.txt`).
- Sürüm kapısı notu: `scripts/yayinla.sh` APK'yı repo kökünde arar; APK bu sandbox'a
  indirilemez (artifact/asset CDN'leri `*.blob.core.windows.net`, `objects.githubusercontent.com`
  ağ izin listesi dışında) → paket zip'leri üretilir, APK+sağlama GitHub Release'te durur.

### v7.9.1 Drive dosya kimlikleri (2027-01-01 yayını)
`scripts/yayinla.sh` içindeki sabit ID'ler v7.5.0/v13 dosyalarına işaret ediyor ve bu
yayında **üzerlerine yazılmadı** (geri alınamaz veri kaybı olmaması için sürümlü yeni
dosyalar açıldı):

| dosya | Drive ID |
|---|---|
| `borsam-v7.9.1-kaynak.zip` | `1WljK-VcBjIQgbfxF9JICar4owTP3hpbU` |
| `borsam-worker-7.9.1.zip` | `1ZVorSVkziDR-SAYt1OmnkrBTxl-Tb7TI` |
| `borsam-v23.apk-BAGLANTI-SHA256.md` | `13TDkczhPTHI3McR6xvJ9f01kdDpN9nEm` |

Kalıcı karar bekliyor: ya script'teki ID'ler bu yeni dosyalara taşınır (bundan sonra
"üzerine yaz" davranışı) ya da her sürüm sürümlü yeni dosya olarak kalır. İkincisi
Drive'ın `keep_revision_forever`/revizyon geçmişiyle de uyumlu; öneri: **sürümlü dosya
+ klasörde bir `SONSURUM.md`**.
