#!/usr/bin/env sh
set -eu

backup_file="${1:-}"
confirmation="${2:-}"
environment_file="${3:-deploy/.env.production}"
compose_file="${4:-deploy/docker-compose.production.yml}"

if [ "$confirmation" != "--confirm-restore" ]; then
  echo "Restore replaces the current database contents." >&2
  echo "Usage: sh scripts/restore-database.sh BACKUP_FILE --confirm-restore [ENV_FILE] [COMPOSE_FILE]" >&2
  exit 1
fi
if [ ! -f "$backup_file" ]; then
  echo "Backup file not found: $backup_file" >&2
  exit 1
fi
if [ ! -f "$environment_file" ]; then
  echo "Environment file not found: $environment_file" >&2
  exit 1
fi

file_name="lol-auction-restore-$(date -u +%Y%m%d-%H%M%S)-$$.dump"
container_path="/tmp/$file_name"
restore_command='pg_restore --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges --exit-on-error "'"$container_path"'"'

cleanup() {
  docker compose --env-file "$environment_file" -f "$compose_file" exec -T postgres rm -f "$container_path" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker compose --env-file "$environment_file" -f "$compose_file" cp "$backup_file" "postgres:$container_path"
docker compose --env-file "$environment_file" -f "$compose_file" exec -T postgres sh -c "$restore_command"

echo "Database restored from: $backup_file"
