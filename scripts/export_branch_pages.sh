#!/usr/bin/env bash
set -euo pipefail

root=$(git rev-parse --show-toplevel)
cd "$root"
target="$root/pages-app"
if [[ -e "$target" && ! -f "$target/.pathstory-export" ]]; then
  printf 'Refusing to replace an unrelated pages-app directory.\n' >&2
  exit 1
fi

env -u NEXT_PUBLIC_PATHSTORY_API_URL NEXT_TELEMETRY_DISABLED=1 \
  PATHSTORY_BASE_PATH=/PathStory-UserJourney/pages-app pnpm build

rm -rf -- "$target"
mkdir -p "$target"
cp -R apps/web/out/. "$target"
touch "$target/.pathstory-export"
touch .nojekyll
