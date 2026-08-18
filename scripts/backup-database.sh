#!/usr/bin/env sh
set -eu

environment_file="${1:-deploy/.env.production}"
compose_file="${2:-deploy/docker-compose.production.yml}"
output_directory="${3:-backups}"

if [ ! -f "$environment_file" ]; then
  echo "Environment file not found: $environment_file" >&2
  exit 1
fi

mkdir -p "$output_directory"
timestamp="$(date -u +%Y%m%d-%H%M%S)"
file_name="lol-auction-$timestamp.dump"
target_path="$output_directory/$file_name"
container_path="/tmp/$file_name"
dump_command='pg_dump --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --format=custom --file="'"$container_path"'"'

cleanup() {
  docker compose --env-file "$environment_file" -f "$compose_file" exec -T postgres rm -f "$container_path" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker compose --env-file "$environment_file" -f "$compose_file" exec -T postgres sh -c "$dump_command"
docker compose --env-file "$environment_file" -f "$compose_file" cp "postgres:$container_path" "$target_path"

echo "Database backup created: $target_path"
