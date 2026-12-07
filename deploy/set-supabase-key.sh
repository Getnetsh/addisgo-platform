#!/usr/bin/env bash
# Store the Supabase service-role key in /opt/sholgo/.env and restart the API. The key is never printed.
# Copy the key from Supabase (Project Settings -> API -> service_role), then on your Mac:
#   pbpaste | ssh root@2.25.240.19 /opt/sholgo/set-supabase-key.sh
set -euo pipefail
F=/opt/sholgo/.env
if [ -t 0 ]; then
  read -rsp "Paste the Supabase service_role key: " KEY; echo
else
  KEY="$(cat | tr -d '[:space:]')"
fi
[ -n "$KEY" ] || { echo "No key received. Nothing changed."; exit 1; }
[ -f "$F" ] || install -m 600 /dev/null "$F"
TMP="$(mktemp)"; chmod 600 "$TMP"
grep -v '^SUPABASE_SERVICE_ROLE_KEY=' "$F" > "$TMP" || true
printf 'SUPABASE_SERVICE_ROLE_KEY=%s\n' "$KEY" >> "$TMP"
cat "$TMP" > "$F"; rm -f "$TMP"
echo "Key saved. Restarting SholGo API..."
docker compose -f /opt/sholgo/docker-compose.yml up -d --force-recreate sholgo-api
sleep 4
docker logs --tail 5 sholgo-api 2>&1 | grep -v -i key || true
