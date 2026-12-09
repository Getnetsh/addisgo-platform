#!/usr/bin/env bash
# Sync SholGo to Hostinger VPS, build Docker images, configure Caddy, and start containers.
# Usage: deploy/deploy.sh [user@host]
#   Owner:        deploy/deploy.sh                       (root@2.25.240.19)
#   Contributor:  deploy/deploy.sh deploy@2.25.240.19    (key-only user in the docker group)
set -euo pipefail
HOST="${1:-root@2.25.240.19}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE=/opt/sholgo

echo "1/4  syncing SholGo source to $HOST:$REMOTE/src"
ssh "$HOST" "mkdir -p $REMOTE/src"
rsync -az --delete \
  --exclude node_modules --exclude .git --exclude .next --exclude 2026-11-12 \
  --exclude '*.log' --exclude '.DS_Store' --exclude '__pycache__' --exclude '*.pyc' \
  "$ROOT/" "$HOST:$REMOTE/src/"

echo "2/4  copying compose and server scripts"
scp -q "$ROOT/deploy/docker-compose.yml" "$ROOT/deploy/run.sh" "$ROOT/deploy/add-caddy-block.sh" "$ROOT/deploy/set-supabase-key.sh" "$HOST:$REMOTE/"
ssh "$HOST" "chmod +x $REMOTE/run.sh $REMOTE/add-caddy-block.sh $REMOTE/set-supabase-key.sh; [ -f $REMOTE/.env ] || install -m 600 /dev/null $REMOTE/.env; if [ \"\$(id -u)\" = 0 ] && id deploy >/dev/null 2>&1; then chown deploy:deploy $REMOTE; chown -R deploy:deploy $REMOTE/src $REMOTE/*.sh $REMOTE/docker-compose.yml; chown root:deploy $REMOTE/.env; chmod 640 $REMOTE/.env; fi"

echo "3/4  building API and Web Docker images on $HOST"
ssh "$HOST" "set -o pipefail; cd $REMOTE/src && docker build -f deploy/Dockerfile.api -t sholgo-api:latest . 2>&1 | tail -5"
ssh "$HOST" "set -o pipefail; cd $REMOTE/src && set -a; [ -f $REMOTE/.env ] && . $REMOTE/.env; [ -f apps/web/.env.example ] && [ -z \"\${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-}\" ] && . apps/web/.env.example; set +a; docker build -f deploy/Dockerfile.web --build-arg NEXT_PUBLIC_API_URL=https://sholgo.sholit.com/api/v1 --build-arg NEXT_PUBLIC_SUPABASE_URL=\"\${NEXT_PUBLIC_SUPABASE_URL:-https://bmdkqaangzrwzozftdrx.supabase.co}\" --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=\"\${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-}\" -t sholgo-web:latest . 2>&1 | tail -5"

echo "4/4  starting containers and updating Caddy"
ssh "$HOST" "bash $REMOTE/run.sh && bash $REMOTE/add-caddy-block.sh"
echo "Done. Live at https://sholgo.sholit.com"
