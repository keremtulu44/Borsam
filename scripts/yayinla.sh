#!/usr/bin/env bash
# Borsam sürüm yayınlama — GitHub Releases (+ Drive yönergesi).
# Kullanım:
#   bash scripts/yayinla.sh                 # APK repo kökünde varsa onu da yükler
#   bash scripts/yayinla.sh --cihaz-yok     # APK yoksa yalnız zip'leri yükler
#   bash scripts/yayinla.sh --taslak        # release'i taslak olarak oluşturur
set -euo pipefail

KOK="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$KOK"

CIHAZ_YOK=0
TASLAK=""
for a in "$@"; do
  case "$a" in
    --cihaz-yok) CIHAZ_YOK=1 ;;
    --taslak) TASLAK="--draft" ;;
    *) echo "Bilinmeyen argüman: $a" >&2; exit 2 ;;
  esac
done

# --- 1. Sürüm kimliği (tek kaynak: src/lib/version.js) ---
VER="$(node -e "import('./src/lib/version.js').then(m=>process.stdout.write(m.versionInfo().version))")"
BUILD="$(node -e "import('./src/lib/version.js').then(m=>process.stdout.write(String(m.versionInfo().build)))")"
SEMA="$(node -e "import('./src/lib/version.js').then(m=>process.stdout.write(m.versionInfo().schemaVersion))")"
ETIKET="v${VER}"
echo "Sürüm: ${VER} · build ${BUILD} · şema ${SEMA} · etiket ${ETIKET}"

CIKTI="$KOK/dagitim"
mkdir -p "$CIKTI"
rm -f "$CIKTI"/*.zip "$CIKTI"/SHA256SUMS.txt 2>/dev/null || true

# --- 2. Paketler ---
KAYNAK="borsam-v${VER}-kaynak.zip"
WORKER="borsam-worker-${VER}.zip"

( cd "$KOK" && zip -qr "$CIKTI/$KAYNAK" src test borsam/src borsam/test borsam/tools \
    borsam/index.html borsam/vite.config.js borsam/package.json borsam/package-lock.json \
    borsam/capacitor.config.json borsam/android/app/src/main/AndroidManifest.xml \
    README.md SURUM-DAGITIMI.md \
    -x "*/node_modules/*" "*/artifacts/*" "*/www/*" ) 
( cd "$KOK" && zip -qr "$CIKTI/$WORKER" src package.json package-lock.json wrangler.toml README.md )

DOSYALAR=("$CIKTI/$KAYNAK" "$CIKTI/$WORKER")

# --- 3. APK ---
APK="$KOK/borsam-v${BUILD}.apk"
if [[ -f "$APK" ]]; then
  cp "$APK" "$CIKTI/"
  DOSYALAR+=("$CIKTI/borsam-v${BUILD}.apk")
  echo "APK bulundu: borsam-v${BUILD}.apk ($(stat -c%s "$APK") bayt)"
elif [[ $CIHAZ_YOK -eq 0 ]]; then
  echo "UYARI: borsam-v${BUILD}.apk bulunamadı. --cihaz-yok ile çalıştırın veya APK'yı repo köküne koyun." >&2
  exit 3
else
  echo "APK yok: yalnız zip'ler yüklenecek (--cihaz-yok)."
fi

# --- 4. Özet listesi ---
( cd "$CIKTI" && sha256sum *.zip *.apk 2>/dev/null > SHA256SUMS.txt || true
  md5sum *.zip *.apk 2>/dev/null >> SHA256SUMS.txt || true )
DOSYALAR+=("$CIKTI/SHA256SUMS.txt")

# --- 5. Sürüm notları ---
NOTLAR="$CIKTI/notlar.md"
node -e "import('./src/lib/version.js').then(m=>{const c=m.CHANGELOG[0],v=m.versionInfo();
const out=['## Borsam '+c.version+' (build '+v.build+' · şema '+v.schemaVersion+')','',c.summary,'','### Değişiklikler',...c.changes.map(x=>'- '+x),''];
process.stdout.write(out.join('\n'));})" > "$NOTLAR"
if [[ $CIHAZ_YOK -eq 1 && ! -f "$APK" ]]; then
  printf '\n> Not: APK asset’i bu yayında yok; hazır olduğunda `gh release upload %s borsam-v%s.apk --clobber` ile eklenir.\n' "$ETIKET" "$BUILD" >> "$NOTLAR"
fi

# --- 6. GitHub Release ---
if ! gh auth status >/dev/null 2>&1; then
  echo "HATA: gh oturumu yok. GitHub bağlantısı gerekiyor." >&2
  exit 4
fi

if gh release view "$ETIKET" >/dev/null 2>&1; then
  echo "Release ${ETIKET} var; asset'ler güncelleniyor."
  gh release upload "$ETIKET" "${DOSYALAR[@]}" --clobber
  gh release edit "$ETIKET" --notes-file "$NOTLAR"
else
  gh release create "$ETIKET" "${DOSYALAR[@]}" \
    --target main \
    --title "Borsam ${VER} (build ${BUILD})" \
    --notes-file "$NOTLAR" $TASLAK
fi

echo
echo "GitHub: https://github.com/keremtulu44/Borsam/releases/tag/${ETIKET}"
echo
echo "DRIVE (MCP bağlayıcısıyla update_file):"
echo "  APK        -> 1oWAznNxlloETAOZvO-hV4nQJQ9SPGYE8   ($CIKTI/borsam-v${BUILD}.apk)"
echo "  kaynak zip -> 1cIazpxjrntxjWqJh44iHnkKdS9KS68kT   ($CIKTI/$KAYNAK)"
echo "  worker zip -> 1qr4onq1P7Sx-jKIUXrsa5zTHQ8rbVrI2   ($CIKTI/$WORKER)"
echo "  klasör     -> 1IQvj9xqXtWKfWemKOa9aspiw0DklaPpR"
