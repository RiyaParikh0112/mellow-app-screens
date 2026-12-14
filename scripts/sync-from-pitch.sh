#!/bin/sh
# Copy the latest phone screens from pitch/ into this repo, then commit and push.
# Run from anywhere: sh sites/mellow-app-screens/scripts/sync-from-pitch.sh "message"
set -e
R="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$R/../../pitch"
for f in night.html night.js night.css; do cp "$SRC/$f" "$R/$f"; done
rsync -a --delete --exclude .claude --exclude '.DS_Store' --exclude shots --exclude cloudalign.jpg --exclude comforter.png --exclude hero.jpg --exclude 'pillow-760*' --exclude puff.jpg --exclude slow-tide.png "$SRC/assets/" "$R/assets/"
mkdir -p "$R/mascots/img/cloud/web"
cp "$SRC/mascots/mascot.js" "$R/mascots/mascot.js"
rsync -a --delete --exclude .claude --exclude '.DS_Store' "$SRC/mascots/img/cloud/web/" "$R/mascots/img/cloud/web/"
cd "$R"
git add -A
if git diff --cached --quiet; then echo "No changes."; exit 0; fi
git commit -q -m "${1:-Update screens from design}"
git push -q
echo "Pushed: $(git log -1 --format='%h %s')"
