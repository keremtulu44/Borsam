#!/usr/bin/env bash
# Web ekranını derler, Android projesine kopyalar ve imzalı APK üretir.
# Gerekenler: Node 24+, JDK 21, Android SDK (ANDROID_HOME). Kullanım: SURUM=2 ./apk-yap.sh
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules ] || npm ci
npm test
npm run build
npx cap sync android
(cd android && ./gradlew assembleRelease --no-daemon --max-workers=1 --console=plain)
mkdir -p apk
cp android/app/build/outputs/apk/release/app-release.apk apk/borsam.apk
ls -l apk
