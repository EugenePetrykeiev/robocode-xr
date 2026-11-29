#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

suite=${1:-all}
case "$suite" in
  all|api|browser) ;;
  *) echo "Usage: bash tests/run-stack.sh [all|api|browser] [Playwright options]" >&2; exit 2 ;;
esac
if [ "$#" -gt 0 ]; then shift; fi

test_dir=$(mktemp -d)
project="robocode-xr-tests-${test_dir##*.}"
project=$(printf '%s' "$project" | tr '[:upper:]' '[:lower:]')
unset ADMIN_LOGIN ADMIN_PASSWORD POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD LICENSE_TIMEZONE COOKIE_SECURE APP_ORIGIN ADMIN_PORT BIND_ADDRESS
unset LOCAL_MAIL_FAIL_FIRST_RECIPIENTS
export RX_TEST_ADMIN=qa-admin
export RX_TEST_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
cat > "$test_dir/stack.env" <<ENV
ADMIN_LOGIN=$RX_TEST_ADMIN
ADMIN_PASSWORD=$RX_TEST_PASSWORD
POSTGRES_DB=robocode_test
POSTGRES_USER=robocode_test
POSTGRES_PASSWORD=$RX_TEST_PASSWORD
LICENSE_TIMEZONE=Europe/Kyiv
BIND_ADDRESS=127.0.0.1
ADMIN_PORT=0
COOKIE_SECURE=false
APP_ORIGIN=
LOCAL_MAIL_FAIL_FIRST_RECIPIENTS=delivery-fail@example.com
ENV

compose=(docker compose --env-file "$test_dir/stack.env" --project-name "$project" -f compose.yaml)
cleanup() {
  local status=$?
  trap - EXIT
  if [ "$status" -ne 0 ]; then "${compose[@]}" logs --tail 30 || true; fi
  if ! "${compose[@]}" down --volumes; then status=1; fi
  rm -f "$test_dir/stack.env"
  rmdir "$test_dir"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

"${compose[@]}" up -d --build --wait --wait-timeout 90
export RX_TEST_URL="http://$("${compose[@]}" port backend 8000)"
export RX_TEST_PROJECT="$project" RX_TEST_ENV="$test_dir/stack.env"
if [ "$suite" != browser ]; then python3 -m unittest discover -s tests -p 'stack_*.py' -v; fi
if [ "$suite" != api ]; then npm --prefix tests/browser test -- "$@"; fi
