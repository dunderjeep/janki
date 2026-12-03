#!/bin/sh
# Nightly: pg_dump of janki's database into the bucket, under backups/.
# Retention by overwriting: db-<Weekday>.dump keeps the last 7 nights,
# db-month-<MM>.dump the first night of each month for a year.
# Needs DATABASE_URL, BACKUP_BUCKET, BACKUP_ENDPOINT, BACKUP_ACCESS_KEY, BACKUP_SECRET_KEY.
set -eu
: "${DATABASE_URL:?}" "${BACKUP_BUCKET:?}" "${BACKUP_ENDPOINT:?}" "${BACKUP_ACCESS_KEY:?}" "${BACKUP_SECRET_KEY:?}"

file=/tmp/janki.dump
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$file"
# A dump too small to be real is a failure, not a backup to keep.
size=$(stat -c %s "$file")
[ "$size" -gt 1000000 ] || { echo "backup: dump only $size bytes, not uploading" >&2; exit 1; }

host=${BACKUP_ENDPOINT#https://}
put() {
  curl --fail --silent --show-error --aws-sigv4 "aws:amz:auto:s3" \
    --user "$BACKUP_ACCESS_KEY:$BACKUP_SECRET_KEY" \
    -H "Content-Type: application/octet-stream" \
    --upload-file "$file" "https://$BACKUP_BUCKET.$host/backups/$1"
}
put "db-$(date -u +%a).dump"
[ "$(date -u +%d)" = "01" ] && put "db-month-$(date -u +%m).dump"
put "db-latest.dump"
echo "backup: $size bytes uploaded ($(date -u +%FT%TZ))"
