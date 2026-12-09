#!/usr/bin/env bash
# Adds sholgo.sholit.com to the shared Caddy container (dagu-caddy-1) with a dated backup and config validation.
# Run on the server: bash /opt/sholgo/add-caddy-block.sh
set -euo pipefail
F=/opt/dagu/infrastructure/docker/Caddyfile

# Ask the Caddy container first: the non-root deploy user cannot read $F directly.
if docker exec dagu-caddy-1 grep -q '^sholgo.sholit.com' /etc/caddy/Caddyfile 2>/dev/null; then
  echo "sholgo.sholit.com already present in Caddy config."
  exit 0
fi

if [ ! -w "$F" ]; then
  echo "sholgo.sholit.com is not in Caddy yet, and only root can add it. Ask the server owner to run: bash /opt/sholgo/add-caddy-block.sh"
  exit 1
fi

TS=$(date -u +%Y%m%dT%H%M%SZ)
cp -p "$F" "$F.bak-sholgo-$TS"
echo "Backup: $F.bak-sholgo-$TS"
cp "$F" /tmp/Caddyfile.sholgo.candidate

cat >> /tmp/Caddyfile.sholgo.candidate <<'EOF'

# SholGo: rider website, operator portal, and FastAPI backend.
# Web listens on 127.0.0.1:3060 and API listens on 127.0.0.1:3061 (managed in /opt/sholgo).
sholgo.sholit.com {
	encode zstd gzip
	header Strict-Transport-Security "max-age=31536000"
	handle /api/v1/* {
		reverse_proxy 127.0.0.1:3061
	}
	handle {
		reverse_proxy 127.0.0.1:3060
	}
}
EOF

docker cp /tmp/Caddyfile.sholgo.candidate dagu-caddy-1:/tmp/Caddyfile.candidate
if ! docker exec dagu-caddy-1 caddy validate --config /tmp/Caddyfile.candidate --adapter caddyfile >/dev/null 2>&1; then
  echo "Caddy did not accept the new file. Nothing was changed."
  docker exec dagu-caddy-1 caddy validate --config /tmp/Caddyfile.candidate --adapter caddyfile 2>&1 | tail -5
  rm -f /tmp/Caddyfile.sholgo.candidate
  docker exec dagu-caddy-1 rm -f /tmp/Caddyfile.candidate || true
  exit 1
fi

cat /tmp/Caddyfile.sholgo.candidate > "$F"
if docker exec dagu-caddy-1 caddy reload --config /tmp/Caddyfile.candidate --adapter caddyfile; then
  echo "Reloaded. sholgo.sholit.com is now routed."
else
  cat "$F.bak-sholgo-$TS" > "$F"
  docker cp "$F" dagu-caddy-1:/tmp/Caddyfile.candidate
  docker exec dagu-caddy-1 caddy reload --config /tmp/Caddyfile.candidate --adapter caddyfile || true
  echo "Reload failed; previous Caddyfile restored."
  exit 1
fi

rm -f /tmp/Caddyfile.sholgo.candidate
docker exec dagu-caddy-1 rm -f /tmp/Caddyfile.candidate
