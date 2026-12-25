# Borsam Sürüm Dağıtımı — GitHub + Drive (çift kayıt kuralı)

Her sürüm **iki yerde birden** yayınlanır. Drive'a yükleyip GitHub'ı atlamak yasak; GitHub'a tag/asset koyup Drive'ı atlamak da yasak.

## 1. Sürüm kimliği
Tek kaynak: `src/lib/version.js` (worker) + `borsam/src/version.js` (uygulama) + iki `package.json`.

| Alan | Şu anki değer |
|---|---|
| Sürüm | `7.4.0` |
| Build (versionCode) | `12` |
| Şema | `2026-12-25.v4` |
| Skor profili | `full-v2` (legacy `full-v1`) |

Sürüm yükseltirken bu 4 dosya **birlikte** güncellenir; `CHANGELOG` kaydı zorunludur (kaldırma/yeniden adlandırma varsa `deprecated` + şema artışı + changelog).

## 2. Yerel derleme
```bash
# worker testleri
npm test

# uygulama testleri + çizim görsel doğrulaması (gerçek canvas)
cd borsam && npm ci && npm test

# web paketi + imzalı APK (saf Python imzalayıcı)
cd borsam && npx vite build --outDir www && python3 tools/apk_imzala.py
```
`apk_imzala.py` taban APK'yı (`REFERENCE`) yeniden paketleyip v1+v2+v3 imzalar. Android SDK/Gradle bu ortamda gerekmez.

## 3. Yayınla (tek komut)
```bash
bash scripts/yayinla.sh
```
Betik sırayla:
1. sürüm kimliğini okur (`7.4.0` / `12`),
2. iki zip üretir (`borsam-v<ver>-kaynak.zip`, `borsam-worker-<ver>.zip`),
3. `sha256` + `md5` listesini yazar (`dağıtım/SHA256SUMS.txt`),
4. GitHub Release'i oluşturur ve **APK + iki zip**'i asset olarak yükler,
5. Google Drive adımlarını ekrana basar (dosya kimlikleri `scripts/yayinla.sh` içinde).

APK elimizde yoksa (ör. temiz sandbox) betik `--cihaz-yok` ile çalışır: yalnız zip'ler yüklenir ve sürüm notuna *"APK asset'i sonradan eklenecek"* uyarısı düşer. APK'yı sonradan eklemek için:

```bash
gh release upload v7.4.0 borsam-v12.apk --clobber
```

## 4. Doğrulama (yayın sonrası zorunlu)
```bash
gh release view v7.4.0 --json assets --jq '.assets[] | {name, size}'
python3 - <<'PY'   # APK imza + sürüm kontrolü
import zipfile, re, hashlib, base64
z = zipfile.ZipFile('borsam-v12.apk')
mf = z.read('META-INF/MANIFEST.MF').decode('utf-8', 'replace')
ok = bad = 0
for sec in re.split(r'\r?\n\r?\n', mf)[1:]:
    n = re.search(r'Name: (.+)', sec); d = re.search(r'SHA-256-Digest: (.+)', sec)
    if not (n and d): continue
    got = base64.b64encode(hashlib.sha256(z.read(n.group(1).strip())).digest()).decode()
    ok, bad = (ok + 1, bad) if got == d.group(1).strip() else (ok, bad + 1)
print('v1 imza bölümü ok:', ok, 'uyuşmazlık:', bad)
PY
```
Beklenen: `uyuşmazlık: 0`, sertifika parmak izi `3D:E1:…:88:F0`, `versionCode 12`.

## 5. Drive tarafı
| Dosya | Drive kimliği |
|---|---|
| `borsam-v12.apk` | `1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8` |
| kaynak zip | `1cIazpxjrntxjWqJh44iHnkKdS9KS68kT` |
| worker zip | `1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2` |
| klasör | `1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR` |

Drive güncellemesi MCP bağlayıcısıyla (`update_file`, `file_path` + `name`) yapılır; aynı kimlikler korunur, yeni dosya oluşturulmaz.

## 6. Worker deploy (elle)
Bu ortamda Cloudflare kimliği yok; yayın sonrası deploy kullanıcı tarafında:
```bash
npx wrangler deploy            # MCP_TOKEN / READONLY_TOKEN secret olarak tanımlı olmalı
python3 regression.py --tag fix   # canlı uçta 0 FAIL hedefi
```
