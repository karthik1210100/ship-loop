#!/usr/bin/env bash
# Read-only snapshot of a deployed app for `gates.ts drift`. Run it on the server, for example:
#
#   ssh "$DEPLOY_HOST" "APP_DIR=/srv/app bash -s" < collect-snapshot.sh > snapshot.txt
#
# It prints the deployed commit, files edited on the server, env key NAMES (never values) and, when
# MIGRATIONS_CMD is set, the applied migration versions. It changes nothing: git status and rev-parse, a sed
# that keeps only the names left of "=", and whatever read-only MIGRATIONS_CMD you give it, such as
#
#   MIGRATIONS_CMD='docker compose exec -T -e PGOPTIONS="-c default_transaction_read_only=on" db psql -U app -d app -Atc "SELECT version FROM schema_migrations ORDER BY 1"'
#
# Only lines of digits from MIGRATIONS_CMD are kept, so a header or an error message cannot leak a value.
set -eu
export LC_ALL=C
: "${APP_DIR:?set APP_DIR to the app folder on the server}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"

cd "$APP_DIR"
echo "sha $(git rev-parse HEAD)"
echo "branch $(git rev-parse --abbrev-ref HEAD)"
git status --porcelain --untracked-files=no | sed 's/^/dirty /'

if [ -f "$ENV_FILE" ]; then
  sed -n -E 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=.*/\2/p' "$ENV_FILE" | sort -u | sed 's/^/env_key /'
else
  echo "# env not collected: no file at ENV_FILE"
fi

if [ -n "${MIGRATIONS_CMD:-}" ]; then
  sh -c "$MIGRATIONS_CMD" | tr -d '[:blank:]\r' | grep -E '^[0-9]+$' | sort -u | sed 's/^/migration /' || true
else
  echo "# migrations not collected: set MIGRATIONS_CMD to a read-only query that prints one version per line"
fi
