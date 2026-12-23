#!/bin/sh
set -e

mkdir -p /app/data/uploads/originals /app/data/uploads/processed /app/data/uploads/previews

# Ensure SQLite schema is up to date inside the persistent /app/data directory
npx prisma db push --skip-generate

if [ "$#" -gt 0 ]; then
  exec "$@"
fi

exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
