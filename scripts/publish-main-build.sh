#!/usr/bin/env bash
# Puts the checked downloads in dist/download into the main-build release, with build.json naming the commit
# they were built from. The website's deploy takes them from there. Run by companion-preview.yml on main only.
# build.json goes away first and comes back last, so whoever finds it finds that commit's files beside it.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}" "${GH_TOKEN:?}"
tag=main-build
dir=dist/download

newest=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)
if [ "$newest" != "$GITHUB_SHA" ]; then echo "main is at $newest now; its own run publishes that build."; exit 0; fi

BUILD_MAC=${MAC_RELEASE:-preview} node --input-type=module - "$dir" <<'JS'
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const dir = process.argv[2];
const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const files = {};
for (const manifest of ['macos-release.json', 'linux-release.json', 'windows-release.json']) {
  for (const name of [manifest, read(manifest).file]) files[name] = createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex');
}
const build = { commit: process.env.GITHUB_SHA, version: read('linux-release.json').version, mac: process.env.BUILD_MAC, files };
fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify(build, null, 2) + '\n');
JS

notes="The BeeDazzle app for macOS, Linux and Windows, built and tested from the newest commit on main. The website's deploy takes its downloads from here. To install BeeDazzle, go to https://beedazzle.app/docs."
if gh api "repos/$GITHUB_REPOSITORY/releases/tags/$tag" --silent 2>/dev/null; then
  gh release delete-asset "$tag" build.json --yes 2>/dev/null || true
  # The tag follows main, so the release's source is what its files were built from.
  gh api -X PATCH "repos/$GITHUB_REPOSITORY/git/refs/tags/$tag" -f sha="$GITHUB_SHA" -F force=true --silent
else
  gh release create "$tag" --target "$GITHUB_SHA" --prerelease --title 'Newest build from main' --notes "$notes"
fi
mapfile -t files < <(node -p "Object.keys(JSON.parse(require('fs').readFileSync('$dir/build.json', 'utf8')).files).join('\n')")
gh release upload "$tag" "${files[@]/#/$dir/}" --clobber
# Downloads of an older version.
gh release view "$tag" --json assets --jq '.assets[].name' | while read -r name; do
  printf '%s\n' "${files[@]}" | grep -qxF "$name" || gh release delete-asset "$tag" "$name" --yes
done
gh release upload "$tag" "$dir/build.json" --clobber
echo "Published $GITHUB_SHA to the $tag release." | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
