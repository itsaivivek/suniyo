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
# What the server tells phones that have an older app. The number after + in pubspec.yaml must grow for every release.
node -e '
const fs = require("fs"), [, version, code] = /^version: *([0-9.]+)[+]([0-9]+)/m.exec(fs.readFileSync("pubspec.yaml", "utf8"));
const about = { code: Number(code), version, ...JSON.parse(fs.readFileSync("release.json", "utf8")), size: fs.statSync("../data/suniyo.apk").size };
fs.writeFileSync("../data/suniyo.json", JSON.stringify(about, null, 2) + "\n");
console.log(`Ready: data/suniyo.apk and data/suniyo.json (${version}, code ${code})`);
console.log(`To offer it from GitHub: gh release create v${version} data/suniyo.apk data/suniyo.json`);'
