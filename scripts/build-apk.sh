#!/bin/sh
# Builds the signed app: npm run apk -- https://address-of-your-server
# The finished file is data/suniyo.apk and the server offers it at /get.
set -e
cd "$(dirname "$0")/../app"
case "${1:-}" in ""|https://*) ;; *) echo "Give the address as https://..."; exit 1;; esac
[ -f android/key.properties ] || echo "Note: android/key.properties is missing, so this build uses the debug key."
flutter build apk --release --target-platform android-arm,android-arm64 --dart-define=SERVER="${1:-}"
mkdir -p ../data
cp build/app/outputs/flutter-apk/app-release.apk ../data/suniyo.apk
echo "Ready: data/suniyo.apk"
