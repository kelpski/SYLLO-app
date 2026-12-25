#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Syllo database test runner (no Docker required).
#
#   bash supabase/tests/run.sh                 # run all SQL tests
#   bash supabase/tests/run.sh --keep          # leave the cluster running afterwards
#   bash supabase/tests/run.sh --gen-types F   # also regenerate the TS Database type into F
#
# Steps: initdb a throwaway cluster in supabase/tests/.pgdata on a free port →
# apply shim.sql (minimal Supabase auth/roles) → every migration in order →
# seed twice (idempotency) → check the production seed guard → run
# supabase/tests/sql/*.sql → tear down. Exits non-zero on the first failure.
#
# Env: PG_BIN (default: newest /usr/lib/postgresql/*/bin), PG_PORT (default: free port).
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUPABASE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_DIR="$(cd "$SUPABASE_DIR/.." && pwd)"
DATA_DIR="$SCRIPT_DIR/.pgdata"
KEEP=0
GEN_TYPES_OUT=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --keep) KEEP=1; shift ;;
    --gen-types)
      GEN_TYPES_OUT="$2"
      [[ "$GEN_TYPES_OUT" = /* ]] || GEN_TYPES_OUT="$REPO_DIR/$GEN_TYPES_OUT"
      shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "${PG_BIN:-}" ]]; then
  PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
fi
if [[ -z "$PG_BIN" || ! -x "$PG_BIN/postgres" ]]; then
  if command -v pg_ctl >/dev/null 2>&1; then
    PG_BIN="$(dirname "$(command -v pg_ctl)")"
  else
    echo "PostgreSQL server binaries not found (set PG_BIN)" >&2
    exit 1
  fi
fi

PSQL="$PG_BIN/psql"
command -v psql >/dev/null 2>&1 && [[ ! -x "$PSQL" ]] && PSQL="$(command -v psql)"

# PostgreSQL refuses to run as root: run the server as `postgres` (or nobody).
RUN_AS=()
if [[ "$(id -u)" == "0" ]]; then
  if id postgres >/dev/null 2>&1; then PG_OS_USER=postgres; else PG_OS_USER=nobody; fi
  if command -v runuser >/dev/null 2>&1; then
    RUN_AS=(runuser -u "$PG_OS_USER" --)
  else
    RUN_AS=(su -s /bin/bash "$PG_OS_USER" -c)
  fi
fi

as_pg() {
  if [[ ${#RUN_AS[@]} -eq 0 ]]; then
    "$@"
  elif [[ "${RUN_AS[0]}" == "runuser" ]]; then
    "${RUN_AS[@]}" "$@"
  else
    "${RUN_AS[@]}" "$(printf '%q ' "$@")"
  fi
}

PORT="${PG_PORT:-$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()' 2>/dev/null || echo 54329)}"

cleanup() {
  local code=$?
  if [[ $KEEP -eq 1 && $code -eq 0 ]]; then
    echo "cluster kept running: postgresql://postgres@localhost:$PORT/postgres?host=$DATA_DIR"
    echo "stop with: ${RUN_AS[*]} $PG_BIN/pg_ctl -D $DATA_DIR stop && rm -rf $DATA_DIR"
    exit $code
  fi
  if [[ -f "$DATA_DIR/postmaster.pid" ]]; then
    as_pg "$PG_BIN/pg_ctl" -D "$DATA_DIR" -m immediate stop >/dev/null 2>&1 || true
  fi
  rm -rf "$DATA_DIR"
  exit $code
}
trap cleanup EXIT

# fresh cluster
if [[ -f "$DATA_DIR/postmaster.pid" ]]; then
  as_pg "$PG_BIN/pg_ctl" -D "$DATA_DIR" -m immediate stop >/dev/null 2>&1 || true
fi
rm -rf "$DATA_DIR"
mkdir -p "$DATA_DIR"
if [[ "$(id -u)" == "0" ]]; then chown "$PG_OS_USER" "$DATA_DIR"; fi
chmod 700 "$DATA_DIR"

echo "▸ initdb ($PG_BIN, port $PORT)"
as_pg "$PG_BIN/initdb" -D "$DATA_DIR" -U postgres --auth=trust -E UTF8 --no-locale >/dev/null
as_pg "$PG_BIN/pg_ctl" -D "$DATA_DIR" -w -l "$DATA_DIR/server.log" \
  -o "-p $PORT -k $DATA_DIR -c listen_addresses='' -c fsync=off -c timezone=UTC" start >/dev/null

DB_URL="postgresql://postgres@localhost:$PORT/postgres?host=$DATA_DIR"
export PGHOST="$DATA_DIR" PGPORT="$PORT" PGUSER=postgres PGDATABASE=postgres
export PGOPTIONS="-c client_min_messages=warning"

run_sql() {
  "$PSQL" -X -q -v ON_ERROR_STOP=1 --set=SHOW_CONTEXT=errors -f "$1"
}

echo "▸ shim"
run_sql "$SCRIPT_DIR/shim.sql"

echo "▸ migrations"
for f in "$SUPABASE_DIR"/migrations/*.sql; do
  echo "  · $(basename "$f")"
  run_sql "$f"
done

echo "▸ seed (twice, to prove idempotency)"
run_sql "$SUPABASE_DIR/seed/seed.sql"
run_sql "$SUPABASE_DIR/seed/seed.sql"

echo "▸ seed production guard"
if guard_out="$(PGOPTIONS="$PGOPTIONS -c app.environment=production" "$PSQL" -X -q -v ON_ERROR_STOP=1 -f "$SUPABASE_DIR/seed/seed.sql" 2>&1)"; then
  echo "✗ seed ran although app.environment=production" >&2
  exit 1
fi
if ! grep -Eq "Refusing to load (Werloo|Syllo) demo data" <<<"$guard_out"; then
  echo "✗ seed failed for an unexpected reason under app.environment=production:" >&2
  echo "$guard_out" >&2
  exit 1
fi
echo "  ✓ seed refused with app.environment=production"
"$PSQL" -X -q -v ON_ERROR_STOP=1 -c "insert into app_private.instance_settings (key, value) values ('environment', 'production')" >/dev/null
if guard_out="$("$PSQL" -X -q -v ON_ERROR_STOP=1 -f "$SUPABASE_DIR/seed/seed.sql" 2>&1)"; then
  echo "✗ seed ran although app_private.instance_settings marks production" >&2
  exit 1
fi
if ! grep -Eq "Refusing to load (Werloo|Syllo) demo data" <<<"$guard_out"; then
  echo "✗ seed failed for an unexpected reason with the production marker:" >&2
  echo "$guard_out" >&2
  exit 1
fi
"$PSQL" -X -q -v ON_ERROR_STOP=1 -c "delete from app_private.instance_settings where key = 'environment'" >/dev/null
echo "  ✓ seed refused with the app_private production marker"

echo "▸ tests"
run_sql "$SCRIPT_DIR/helpers.sql"
passed=0
for f in "$SCRIPT_DIR"/sql/*.sql; do
  name="$(basename "$f")"
  if out="$("$PSQL" -X -q -v ON_ERROR_STOP=1 -f "$f" 2>&1)"; then
    echo "  ✓ $name"
    passed=$((passed + 1))
  else
    echo "  ✗ $name"
    echo "$out" | sed 's/^/      /'
    exit 1
  fi
done
echo "▸ $passed test files passed"

if [[ -n "$GEN_TYPES_OUT" ]]; then
  echo "▸ generating types → $GEN_TYPES_OUT"
  DATABASE_PSQL="$PSQL" node "$REPO_DIR/packages/database/scripts/gen-types.mjs" > "$GEN_TYPES_OUT.tmp"
  mv "$GEN_TYPES_OUT.tmp" "$GEN_TYPES_OUT"
fi
