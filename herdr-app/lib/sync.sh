#!/bin/sh
# Copy lib/platform.js into every mod that imports it. Run after editing it.
cd "$(dirname "$0")/.." || exit 1
for mod in mods/*/; do
  if grep -q '"\./platform\.js"' "$mod"main.js; then
    cp lib/platform.js "$mod"platform.js
    rm -rf "$mod"platform && cp -r lib/platform "$mod"platform
    echo "synced $mod"
  fi
done
