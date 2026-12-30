#!/usr/bin/env bash
# Copies the published apps from their own repositories into this site, so each
# one opens at https://oryxen.cloud/<app>/. Runs on any computer with git; it
# uses no GitHub Actions minutes.
#   tools/sync-apps.sh            all apps
#   tools/sync-apps.sh casalu     only the named ones
# Then review, `git add -f` the folders and push.
set -euo pipefail
cd "$(dirname "$0")/.."

# repository:branch:folder on the domain
APPS="
Recreo:gh-pages:recreo
LETRIQ:main:LETRIQ
NumberSnipe:main:NumberSnipe
casalu:gh-pages:casalu
Acrobat:main:Acrobat
Kraken:main:Kraken
lenaland:gh-pages:lenaland
Flowlyne:gh-pages:Flowlyne
mykit:gh-pages:mykit
wash:gh-pages:wash
NewAppLeo:gh-pages:NewAppLeo
barcode:gh-pages:barcode
eptool:gh-pages:eptool
lenaa:main:lenaa
Money:main:Money
X:main:X
Game:main:Game
Magic:main:Magic
Maths:main:Maths
"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

for row in $APPS; do
  IFS=: read -r repo branch dir <<<"$row"
  if [ $# -gt 0 ] && [[ " ${*,,} " != *" ${repo,,} "* ]]; then continue; fi
  git -c core.autocrlf=false clone -q --depth 1 -b "$branch" "https://github.com/antoleod/$repo.git" "$tmp/$repo"
  [ -f "$tmp/$repo/index.html" ] || { echo "$repo: no index.html, skipped" >&2; continue; }
  rev=$(git -C "$tmp/$repo" rev-parse --short HEAD)
  rm -rf "$tmp/$repo/.git" "$tmp/$repo/.github" "$tmp/$repo/.nojekyll" "$tmp/$repo/CNAME" "$tmp/$repo/pruebas"
  rm -f "$tmp/$repo"/*.md
  # Links between apps stay on the domain.
  find "$tmp/$repo" -type f \( -name '*.html' -o -name '*.js' -o -name '*.json' -o -name '*.webmanifest' \) -print0 |
    { xargs -0 grep -lZ 'antoleod\.github\.io' || true; } |
    xargs -0 -r sed -i -e 's#antoleod\.github\.io/Recreo#oryxen.cloud/recreo#g' -e 's#antoleod\.github\.io#oryxen.cloud#g'
  # Every app shares this origin: Oryxen PDF may only clear its own caches.
  if [ "$repo" = Acrobat ]; then
    sed -i "s/keys.filter((k) => k !== CACHE/keys.filter((k) => \/^oryxen-(pdf|ocr)-\/.test(k) \&\& k !== CACHE/" "$tmp/$repo/sw.js"
    grep -q 'oryxen-(pdf|ocr)-' "$tmp/$repo/sw.js" || { echo "Acrobat: sw.js changed, check its cache cleanup" >&2; exit 1; }
  fi
  rm -rf "./$dir"; mv "$tmp/$repo" "./$dir"
  echo "$dir <- $repo@$rev"
done
