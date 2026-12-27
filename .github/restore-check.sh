#!/usr/bin/env bash
# Proves that a backup can be restored: puts it into an empty throwaway database and compares every row with the backup file.
# Used by .github/workflows/restore-check.yml. Job logs are public: print totals only, never a row, an email or a database message.
#   LIVE_URL   the live database (only read: its table layout and row counts)
#   TEST_URL   the empty throwaway database (everything is written here)
#   BACKUP     the decrypted backup file        REPO   the folder with supabase/*.sql
set -euo pipefail
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail() { echo "::error::$1"; exit 1; }
# Database errors can quote a row, so only their code is shown.
test_db() { psql "$TEST_URL" -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -v SHOW_CONTEXT=never "$@" 2> "$tmp/err" || { echo "database error code: $(grep -oE 'ERROR: +[0-9A-Z]{5}' "$tmp/err" | head -1)" >&2; return 1; }; }
live_db() { PGOPTIONS='-c default_transaction_read_only=on' psql "$LIVE_URL" -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2> /dev/null; }

# Never write anywhere but an empty database.
[ "$LIVE_URL" != "$TEST_URL" ] || fail "The test database is the live one."
[ "$(test_db -c "select count(*) from information_schema.tables where table_schema in ('public', 'auth')")" = 0 ] || fail "The test database is not empty."

# pg_dump ends a complete file with this line; a cut-off backup lacks it.
tail -n 20 "$BACKUP" | grep -q '^-- PostgreSQL database dump complete' || fail "The backup file is cut off."

# A new project: Supabase's own parts (a stand-in, with the live layout of the two sign-in tables), then our three scripts.
test_db -f "$REPO/tests/sql/shim.sql" > /dev/null || fail "Could not set up the test database."
pg_dump "$LIVE_URL" --schema-only --section=pre-data --no-owner --no-privileges --table=auth.users --table=auth.identities > "$tmp/auth.sql" 2> /dev/null || fail "Could not read the live table layout."
test_db -c 'drop table auth.identities, auth.users' && test_db -f "$tmp/auth.sql" > /dev/null || fail "Could not copy the sign-in tables' layout."
test_db -c 'alter table auth.users add primary key (id)' -c 'alter table auth.identities add primary key (id)' || fail "Could not finish the sign-in tables."
for f in setup media limits; do test_db -f "$REPO/supabase/$f.sql" > /dev/null || fail "supabase/$f.sql failed."; done

# The restore command and the follow-up from docs/sync-setup.md, step 8b ("Restore it").
test_db --single-transaction -c 'SET session_replication_role = replica' -c 'TRUNCATE public.global_limits' -f "$BACKUP" > /dev/null || fail "The backup did not restore."
test_db -f "$REPO/supabase/limits.sql" > /dev/null || fail "limits.sql failed after the restore."
test_db -c 'select public.recount_sync_usage()' > /dev/null || fail "The recount failed after the restore."

# Compare every row: the same rows must come out of the test database as are in the backup file.
pg_dump "$TEST_URL" --data-only --no-owner --table=auth.users --table=auth.identities --table=public.sync_items --table=public.quotas --table=public.global_limits > "$tmp/after.sql" 2> /dev/null || fail "Could not read the test database."
rows() { awk -v t="COPY $2 " '/^\\\.$/ {on = 0} on {print} index($0, t) == 1 {on = 1}' "$1" | LC_ALL=C sort; }
columns() { grep -m1 "^COPY $2 " "$1" || true; }
bad=0
for t in auth.users auth.identities public.sync_items public.quotas public.global_limits; do
  # The two limits tables are missing from a backup made before limits.sql was run, and "quotas" may be empty.
  case $t in public.quotas|public.global_limits) need=0; [ -n "$(columns "$BACKUP" "$t")" ] || { echo "$t: not in this backup"; continue; } ;; *) need=1 ;; esac
  rows "$BACKUP" "$t" > "$tmp/a"; rows "$tmp/after.sql" "$t" > "$tmp/b"
  a=$(wc -l < "$tmp/a"); b=$(wc -l < "$tmp/b"); live=$(live_db "select count(*) from $t") || fail "Could not count the live rows."
  same=no; [ "$(columns "$BACKUP" "$t")" = "$(columns "$tmp/after.sql" "$t")" ] && cmp -s "$tmp/a" "$tmp/b" && same=yes
  echo "$t: backup $a rows, restored $b rows, every row identical: $same, live now: $live"
  [ "$same" = yes ] && [ "$a" -ge "$need" ] || bad=1
done
[ "$(test_db -c 'select count(*) from public.global_limits')" -gt 0 ] || { echo "The storage limits are empty after the restore."; bad=1; }
[ "$bad" = 0 ] || fail "The restored data does not match the backup."
echo "The backup restores completely."
