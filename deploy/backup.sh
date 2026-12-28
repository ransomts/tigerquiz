#!/bin/sh
# Back up the tigerquiz reports: the database, and the files students handed in.
#
#   deploy/backup.sh /srv/tigerquiz/data /srv/backups [keep-days]
#
# Makes two things, and a restore needs both (deploy/restore.sh):
#
#   tigerquiz-2026-01-31.db        the database
#   tigerquiz-2026-01-31-uploads/  what was in uploads/ beside it
#
# A second backup on the same day gets the time in its name as well.
#
# The database runs in WAL mode, so at any moment some committed reports live in
# tigerquiz.db-wal and not yet in tigerquiz.db. Copying the .db file alone can
# therefore lose the most recent games, and copying the three files separately
# can catch them mid-checkpoint and produce a backup that will not open.
# "VACUUM INTO" takes a consistent snapshot of a live database in one file, and
# does not block the running server.
#
# Cron it daily:
#   17 3 * * *  /srv/tigerquiz/deploy/backup.sh /srv/tigerquiz/data /srv/backups
set -eu

DATA_DIR="${1:?usage: backup.sh <data-dir> <backup-dir> [keep-days]}"
BACKUP_DIR="${2:?usage: backup.sh <data-dir> <backup-dir> [keep-days]}"
KEEP_DAYS="${3:-30}"

SRC="$DATA_DIR/tigerquiz.db"

command -v sqlite3 >/dev/null || { echo "backup.sh needs the sqlite3 command" >&2; exit 1; }
[ -f "$SRC" ] || { echo "no database at $SRC" >&2; exit 1; }

# Reports carry student names and identifiers.
umask 077
mkdir -p "$BACKUP_DIR"

# Work out of sight and rename at the end, so an interrupted run never leaves
# something that looks like a backup.
WORK=$(mktemp -d "$BACKUP_DIR/.tigerquiz-partial.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
trap 'exit 1' HUP INT TERM

# The database first: a file is written before the row that names it, so every
# file this snapshot mentions is already there to be copied.
sqlite3 -cmd ".timeout 5000" "$SRC" "VACUUM INTO '$(printf %s "$WORK/db" | sed "s/'/''/g")'"

# Fail loudly rather than keeping a backup that will not open.
sqlite3 "$WORK/db" "PRAGMA integrity_check;" | grep -qx ok || {
  echo "integrity check failed for the backup of $SRC" >&2
  exit 1
}

# Always made, even when empty, so a restore can tell "no files" from a backup
# made before this script copied them.
mkdir "$WORK/uploads"
if [ -d "$DATA_DIR/uploads" ]; then
  # A handed-in file never changes, so one already in the last backup is hard
  # linked instead of stored again. Otherwise thirty backups are thirty copies.
  LAST=$(find "$BACKUP_DIR" -maxdepth 1 -type d -name 'tigerquiz-*-uploads' | sort | tail -n 1)
  (cd "$DATA_DIR/uploads" && find . -type f) > "$WORK/files"
  while IFS= read -r f; do
    mkdir -p "$WORK/uploads/$(dirname "$f")"
    if [ -n "$LAST" ] && cmp -s "$DATA_DIR/uploads/$f" "$LAST/$f" && ln "$LAST/$f" "$WORK/uploads/$f" 2>/dev/null; then
      continue
    fi
    # gone since it was listed is fine; anything else is a failed backup
    cp "$DATA_DIR/uploads/$f" "$WORK/uploads/$f" || [ ! -e "$DATA_DIR/uploads/$f" ]
  done < "$WORK/files"
fi

# Say so if a report names a file that is not here. Not a failure: it was
# already missing, and the rest is still worth keeping.
if [ -n "$(sqlite3 "$WORK/db" "SELECT 1 FROM sqlite_master WHERE name = 'uploads'")" ]; then
  sqlite3 "$WORK/db" "SELECT game_id || '/' || path FROM uploads" > "$WORK/rows"
  while IFS= read -r row; do
    [ -f "$WORK/uploads/${row%%/*}/${row##*/}" ] || echo "warning: a report names a file that is missing: ${row%%/*}/${row##*/}" >&2
  done < "$WORK/rows"
fi

# Never over an existing backup: the first one today may be the good one.
taken() { [ -e "$BACKUP_DIR/$NAME.db" ] || [ -e "$BACKUP_DIR/$NAME-uploads" ]; }
NAME="tigerquiz-$(date +%Y-%m-%d)"
if taken; then NAME="tigerquiz-$(date +%Y-%m-%d-%H%M%S)"; fi
while taken; do sleep 1; NAME="tigerquiz-$(date +%Y-%m-%d-%H%M%S)"; done
DEST="$BACKUP_DIR/$NAME.db"

# The database last: once it is there, the backup is whole.
mv "$WORK/uploads" "$BACKUP_DIR/$NAME-uploads"
mv "$WORK/db" "$DEST"

# Only now that there is a new one, drop the old ones.
find "$BACKUP_DIR" -name 'tigerquiz-*.db' -type f -mtime "+$KEEP_DAYS" | while IFS= read -r old; do
  rm -rf "${old%.db}-uploads"
  rm -f "$old"
done
# and whatever a run that was killed outright left behind
find "$BACKUP_DIR" -maxdepth 1 -type d -mtime "+$KEEP_DAYS" -name 'tigerquiz-*-uploads' | while IFS= read -r dir; do
  [ -e "${dir%-uploads}.db" ] || rm -rf "$dir"
done
find "$BACKUP_DIR" -maxdepth 1 -type d -mtime +1 -name '.tigerquiz-partial.*' -exec rm -rf {} +

echo "backed up to $DEST ($(du -h "$DEST" | cut -f1)) and $NAME-uploads/ ($(find "$BACKUP_DIR/$NAME-uploads" -type f | wc -l | tr -d ' ') files)"
