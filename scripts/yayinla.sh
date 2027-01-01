#!/usr/bin/env bash
# Borsam sürüm yayınlama — artefaktları GitHub deposuna + GitHub Release'e (asset denemesi) + Drive'a.
#
# Kullanım:
#   bash scripts/yayinla.sh                # APK repo kökünde varsa paketlere eklenir
#   bash scripts/yayinla.sh --cihaz-yok    # APK yoksa yalnız zip'ler
#   bash scripts/yayinla.sh --asset-dene   # GitHub Release asset yüklemesini de dene (uploads.github.com gerekir)
#   bash scripts/yayinla.sh --surumle      # commit + push yap (varsayılan: yalnız yerel üret)
set -euo pipefail

KOK="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$KOK"

CIHAZ_YOK=0
ASSET_DENE=0
SURUMLE=0
for a in "$@"; do
  case "$a" in
    --cihaz-yok) CIHAZ_YOK=1 ;;
    --asset-dene) ASSET_DENE=1 ;;
    --surumle) SURUMLE=1 ;;
    *) echo "Bilinmeyen argüman: $a" >&2; exit 2 ;;
  esac
done

# --- 1. Sürüm kimliği (tek kaynak: src/lib/version.js) ---
VER="$(node -e "import('./src/lib/version.js').then(m=>process.stdout.write(m.versionInfo().version))")"
BUILD="$(node -e "import('./src/lib/version.js').then(m=>process.stdout.write(String(m.versionInfo().build)))")"
SEMA="$(node -e "import('./src/lib/version.js').then(m=>process.stdout.write(m.versionInfo().schemaVersion))")"
ETIKET="v${VER}"
echo "Sürüm: ${VER} · build ${BUILD} · şema ${SEMA} · etiket ${ETIKET}"

CIKTI="$KOK/dagitim/${ETIKET}"
mkdir -p "$CIKTI"
rm -f "$CIKTI"/*.zip "$CIKTI"/SHA256SUMS.txt "$CIKTI"/OKUBENI.md 2>/dev/null || true

# --- 2. Paketler ---
KAYNAK="borsam-v${VER}-kaynak.zip"
WORKER="borsam-worker-${VER}.zip"

# A Worker archive must be self-contained: src/lib/agent.js and src/relay-do.js
# import ../shared/*, while src/index.js also needs the root Wrangler config.
# The source archive includes the same runtime files plus the root test/config
# entry points so it can be extracted and checked without the original checkout.
zip -qr "$CIKTI/$KAYNAK" src test shared scripts borsam/src borsam/test borsam/tools \
  borsam/index.html borsam/vite.config.js borsam/package.json borsam/package-lock.json \
  borsam/capacitor.config.json borsam/android/app/src/main/AndroidManifest.xml \
  package.json package-lock.json wrangler.toml README.md SURUM-DAGITIMI.md \
  -x "*/node_modules/*" "*/artifacts/*" "*/www/*"
zip -qr "$CIKTI/$WORKER" src shared package.json package-lock.json wrangler.toml README.md

# --- 3. APK ---
APK="$KOK/borsam-v${BUILD}.apk"
APK_DURUM="yok"
if [[ -f "$APK" ]]; then
  cp "$APK" "$CIKTI/"
  APK_DURUM="var"
  echo "APK: borsam-v${BUILD}.apk ($(stat -c%s "$APK") bayt)"
elif [[ $CIHAZ_YOK -eq 0 ]]; then
  echo "UYARI: borsam-v${BUILD}.apk bulunamadı (--cihaz-yok ile yalnız zip üretilebilir)." >&2
  exit 3
else
  echo "APK yok: yalnız zip'ler paketlendi."
fi

# --- 4. Özet + okubeni ---
( cd "$CIKTI" && { sha256sum *.zip *.apk 2>/dev/null || true; md5sum *.zip *.apk 2>/dev/null || true; } > SHA256SUMS.txt )

cat > "$CIKTI/OKUBENI.md" <<EOF
# Borsam ${VER} (build ${BUILD}) — yayın paketi

Bu klasör **git içinde** durur; aynı dosyalar Google Drive klasöründe de vardır
(\`1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR\`). Kural: her sürüm **GitHub + Drive** çift kayıt.

| Dosya | Durum |
|---|---|
| \`$KAYNAK\` | var |
| \`$WORKER\` | var |
| \`borsam-v${BUILD}.apk\` | ${APK_DURUM} |
| \`SHA256SUMS.txt\` | sha256 + md5 |

İmza kimliği (kurulu sürümle aynı olmalı): \`CN=Borsam\`, sha256 parmak izi
\`DC:FA:74:86:D2:91:70:17:AE:B5:52:D2:C3:70:BA:7A:65:A3:B0:D3:05:FA:7C:44:C6:5F:24:4D:21:5B:8C:D7\`.

## APK eksikse
\`\`\`bash
# APK'yı repo köküne koyup yeniden çalıştır
cp /indirilen/borsam-v${BUILD}.apk . && bash scripts/yayinla.sh --surumle
\`\`\`
GitHub Release asset yüklemesi bu ortamda \`uploads.github.com\` kapalı olduğu için
denenir ama başarısız olabilir; asıl kopya **git içindeki bu klasördür**.
EOF

# --- 5. Sürüm notları ---
NOTLAR="$CIKTI/notlar.md"
node -e "import('./src/lib/version.js').then(m=>{const c=m.CHANGELOG[0],v=m.versionInfo();
const out=['## Borsam '+c.version+' (build '+v.build+' · şema '+v.schemaVersion+')','',c.summary,'','### Değişiklikler',...c.changes.map(x=>'- '+x),'',
'### Yayın paketleri (depo içinde)','- \`dagitim/${ETIKET}/${KAYNAK}\`','- \`dagitim/${ETIKET}/${WORKER}\`','- \`dagitim/${ETIKET}/SHA256SUMS.txt\`','',
'### Google Drive (aynı sürüm)','- APK: https://drive.google.com/file/d/1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8/view','- Kaynak zip: https://drive.google.com/file/d/1cIazpxjrntxjWqJh44iHnkKdS9KS68kT/view','- Worker zip: https://drive.google.com/file/d/1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2/view','- Klasör: https://drive.google.com/drive/folders/1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR'];
process.stdout.write(out.join('\n'));})" > "$NOTLAR"
if [[ "$APK_DURUM" == "yok" ]]; then
  printf '\n> Not: APK asset’i bu yayında yok; hazır olduğunda `bash scripts/yayinla.sh --surumle` ile depoya ve Drive’a eklenir.\n' >> "$NOTLAR"
else
  printf -- '- `dagitim/%s/borsam-v%s.apk`\n' "$ETIKET" "$BUILD" >> "$NOTLAR"
fi

# --- 6. Git (asıl GitHub kopyası) ---
if [[ $SURUMLE -eq 1 ]]; then
  git add -f "dagitim/${ETIKET}"
  if git diff --cached --quiet; then
    echo "Git: dagitim/${ETIKET} değişmedi, commit atlandı."
  else
    git commit -q -m "yayın: ${ETIKET} (build ${BUILD}) artefaktları + sha256"
    git push -q origin "$(git rev-parse --abbrev-ref HEAD)"
    echo "Git: dagitim/${ETIKET} commit + push tamam."
  fi
else
  echo "Git: --surumle verilmedi; dagitim/${ETIKET} yalnız yerelde üretildi."
  echo "     Yayınlamak için: bash scripts/yayinla.sh --surumle"
fi

# --- 7. GitHub Release (yalnız açık yayın isteğinde) ---
# Varsayılan --cihaz-yok koşusu yalnız yerel artefakt üretir. Aksi hâlde gh
# oturumu olsa bile release/tag oluşturmak beklenmedik bir yan etkidir.
# --surumle mevcut yayın akışını korur; --asset-dene de açık asset isteğidir.
if [[ $SURUMLE -eq 1 || $ASSET_DENE -eq 1 ]]; then
  if gh auth status >/dev/null 2>&1; then
    if gh release view "$ETIKET" >/dev/null 2>&1; then
      gh release edit "$ETIKET" --notes-file "$NOTLAR" >/dev/null && echo "Release: ${ETIKET} notları güncellendi."
    else
      gh release create "$ETIKET" --target "$(git rev-parse --abbrev-ref HEAD)" \
        --title "Borsam ${VER} (build ${BUILD})" --notes-file "$NOTLAR" >/dev/null \
        && echo "Release: ${ETIKET} oluşturuldu."
    fi
    if [[ $ASSET_DENE -eq 1 ]]; then
      echo "Asset yüklemesi deneniyor (uploads.github.com gerekir)…"
      gh release upload "$ETIKET" "$CIKTI"/*.zip "$CIKTI"/SHA256SUMS.txt --clobber \
        && echo "Asset: yüklendi." \
        || echo "Asset: yüklenemedi (ağ kısıtı). Depo içindeki dagitim/${ETIKET} kopyası geçerlidir."
      if [[ "$APK_DURUM" == "var" ]]; then
        gh release upload "$ETIKET" "$CIKTI/borsam-v${BUILD}.apk" --clobber >/dev/null 2>&1 \
          && echo "Asset: APK yüklendi." || echo "Asset: APK yüklenemedi (ağ kısıtı)."
      fi
    fi
    echo "GitHub: https://github.com/keremtulu44/Borsam/releases/tag/${ETIKET}"
  else
    echo "UYARI: gh oturumu yok; release adımı atlandı." >&2
  fi
else
  echo "GitHub Release: atlandı (yalnız --surumle veya --asset-dene ile çalıştırılır)."
fi

# --- 8. Drive yönergesi ---
cat <<EOF

DRIVE (MCP bağlayıcısı → update_file):
  APK        -> 1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8   ($CIKTI/borsam-v${BUILD}.apk)
  kaynak zip -> 1cIazpxjrntxjWqJh44iHnkKdS9KS68kT   ($CIKTI/$KAYNAK)
  worker zip -> 1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2   ($CIKTI/$WORKER)
  klasör     -> 1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR
EOF
