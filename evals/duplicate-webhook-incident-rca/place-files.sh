#!/usr/bin/env bash
# Copies the fixture repository into the current folder and commits it, so the run starts from a clean tree.
set -eu
cp -R "$(dirname "$0")/files/." .
export GIT_AUTHOR_NAME=Dev GIT_AUTHOR_EMAIL=dev@example.com GIT_COMMITTER_NAME=Dev GIT_COMMITTER_EMAIL=dev@example.com
git init -q -b main
git add -A
git commit -q -m "Fixture: the repository as the user has it"
