#!/usr/bin/env bash
# Start or restart the SholGo containers on the server.
set -euo pipefail
cd /opt/sholgo
docker compose -f /opt/sholgo/docker-compose.yml up -d --remove-orphans
docker compose -f /opt/sholgo/docker-compose.yml ps
