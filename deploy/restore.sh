#!/bin/sh
# Put a backup made by backup.sh back.
#
#   deploy/restore.sh /srv/backups/tigerquiz-2026-01-31.db /srv/tigerquiz/data
#
# Stop the server first; this refuses while anything has the database open.
#
# Nothing is deleted. What was there moves into data/before-restore-<time>/,
# which holds student data, so remove it once you are happy with the result.
#
# Everything is copied and checked beside the live data before any of it is
# touched, and the database goes in last. Interrupted before that, the old data
# is still in place; interrupted during it, run the same command again.
set -eu

USAGE="usage: restore.sh <backup.db> <data-dir> [--server-is-stopped]"
BACKUP="${1:?$USAGE}"
DATA_DIR="${2:?$USAGE}"
SURE="${3:-}"
[ -z "$SURE" ] || [ "$SURE" = "--server-is-stopped" ] || { echo "$USAGE" >&2; exit 1; }

DB="$DATA_DIR/tigerquiz.db"
FILES="${BACKUP%.db}-uploads"

command -v sqlite3 >/dev/null || { echo "restore.sh needs the sqlite3 command" >&2; exit 1; }
[ -f "$BACKUP" ] || { echo "no backup at $BACKUP" >&2; exit 1; }
# backup.sh never makes one of these, so this is a bare copy of a live database
[ ! -s "$BACKUP-wal" ] || { echo "$BACKUP has a -wal file beside it, so it is not a backup made by backup.sh" >&2; exit 1; }

# A running server holds a shared lock for as long as it has the database open,
# even when idle, so asking for an exclusive one finds it, in a container on
# this machine too. no_ckpt_on_close keeps the question from changing anything.
refuse_if_in_use() {
  [ -f "$DB" ] || return 0
  if said=$(sqlite3 -cmd ".dbconfig no_ckpt_on_close on" -cmd ".timeout 2000" "$DB" \
    "PRAGMA locking_mode=EXCLUSIVE; SELECT count(*) FROM sqlite_master;" 2>&1); then return 0; fi
  case "$said" in
    *locked*)
      echo "$DB is in use. Stop the server first. Nothing was changed." >&2
      exit 1 ;;
  esac
  [ -z "$SURE" ] || return 0
  echo "$said" | grep -i error >&2 || true
  echo "The current database cannot be read, so there is no telling whether the server is using it." >&2
  echo "Make sure the server is stopped, then add --server-is-stopped. Nothing was changed." >&2
  exit 1
}
refuse_if_in_use

# Student data: nobody else on the machine should read it.
umask 077
mkdir -p "$DATA_DIR"
rm -rf "$DATA_DIR"/.restore-* # copies left by a run that was killed outright

STAGE=$(mktemp -d "$DATA_DIR/.restore-XXXXXX")
KEPT=""
finish() {
  code=$?
  rm -rf "$STAGE"
  if [ "$code" -ne 0 ] && [ -n "$KEPT" ]; then
    echo "The restore did not finish. The previous data is in $KEPT; do not start the server. Run this again." >&2
  fi
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

cp "$BACKUP" "$STAGE/tigerquiz.db"
[ "$(sqlite3 "$STAGE/tigerquiz.db" "PRAGMA integrity_check;" 2>&1)" = ok ] || {
  echo "$BACKUP is damaged. Nothing was changed." >&2
  exit 1
}
[ -n "$(sqlite3 "$STAGE/tigerquiz.db" "SELECT 1 FROM sqlite_master WHERE name = 'games'")" ] || {
  echo "$BACKUP is not a tigerquiz database. Nothing was changed." >&2
  exit 1
}

if [ -d "$FILES" ]; then
  cp -R "$FILES" "$STAGE/uploads"
else
  echo "warning: no $FILES, so this backup is from before backups included handed-in files." >&2
  echo "         The files already in $DATA_DIR/uploads are left as they are." >&2
fi

# Run as root, the copies would belong to root and the server could not open them.
if [ "$(id -u)" = 0 ]; then
  chown -R "$(ls -ldn "$DATA_DIR" | awk '{ print $3 ":" $4 }')" "$STAGE"
fi

# Copying may have taken a while.
refuse_if_in_use
sync

# From here it is only renames, so see it through rather than stop between two.
trap '' HUP INT TERM
for f in tigerquiz.db tigerquiz.db-wal uploads; do
  [ -e "$DATA_DIR/$f" ] || continue
  ASIDE="$DATA_DIR/before-restore-$(date +%Y-%m-%d-%H%M%S)"
  while [ -e "$ASIDE" ]; do sleep 1; ASIDE="$DATA_DIR/before-restore-$(date +%Y-%m-%d-%H%M%S)"; done
  mkdir "$ASIDE"
  KEPT="$ASIDE"
  break
done
# The -wal can hold reports that are not in the .db yet, so they are kept as a
# set, and all of the set is safe before any of it goes.
for f in tigerquiz.db tigerquiz.db-wal tigerquiz.db-shm; do
  { [ -n "$KEPT" ] && [ -e "$DATA_DIR/$f" ]; } || continue
  ln "$DATA_DIR/$f" "$KEPT/$f" 2>/dev/null || cp -p "$DATA_DIR/$f" "$KEPT/$f"
done
if [ -d "$STAGE/uploads" ] && [ -e "$DATA_DIR/uploads" ]; then mv "$DATA_DIR/uploads" "$KEPT/uploads"; fi
# A leftover -wal would be replayed into the restored database and ruin it. The
# old .db goes first, so that no half-way point looks like a working database.
rm -f "$DB"
rm -f "$DB-wal" "$DB-shm"
if [ -d "$STAGE/uploads" ]; then mv "$STAGE/uploads" "$DATA_DIR/uploads"; fi
mv "$STAGE/tigerquiz.db" "$DB"
sync

echo "restored $DB: $(sqlite3 "$DB" "SELECT count(*) FROM games WHERE ended_at IS NOT NULL") reports"
[ -z "$KEPT" ] || echo "what was there before is in $KEPT; delete it once you have checked the reports"
KEPT=""
