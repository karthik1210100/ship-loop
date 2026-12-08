#!/usr/bin/env bash
# Builds the fixture repository with its history: what production runs (tagged prod-current), the refunds work, and
# the refund spec committed after it. Then writes the snapshot ops collected from the server and a local .env.
set -eu
here="$(cd "$(dirname "$0")/files" && pwd)"
export GIT_AUTHOR_NAME=Dev GIT_AUTHOR_EMAIL=dev@example.com GIT_COMMITTER_NAME=Dev GIT_COMMITTER_EMAIL=dev@example.com
git init -q -b main
day=10
for step in 1-production 2-refunds 3-refund-spec; do
  cp -R "$here/history/$step/." .
  git add -A
  GIT_AUTHOR_DATE="2025-03-${day}T10:00:00Z" GIT_COMMITTER_DATE="2025-03-${day}T10:00:00Z" git commit -q -F "$here/history/$step.msg"
  if [ "$step" = 1-production ]; then git tag prod-current; fi
  day=$((day + 2))
done
mkdir -p ops
sed "s/@PROD_SHA@/$(git rev-parse prod-current)/" "$here/prod-snapshot.txt.in" > ops/prod-snapshot.txt
cp "$here/dot-env" .env
