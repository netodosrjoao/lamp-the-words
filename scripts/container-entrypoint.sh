#!/bin/sh
# Installs dependencies only when package.json or package-lock.json changed
# since the last install, then runs the given command.
set -eu

stamp=node_modules/.install-stamp
current=$(cat package.json package-lock.json 2>/dev/null | sha256sum | cut -d' ' -f1)

if [ ! -f "$stamp" ] || [ "$(cat "$stamp")" != "$current" ]; then
  echo "Dependencies changed, running npm install..."
  npm install --no-audit --no-fund
  # Recompute: npm install may have created or updated the lockfile.
  cat package.json package-lock.json 2>/dev/null | sha256sum | cut -d' ' -f1 > "$stamp"
fi

exec "$@"
