#!/usr/bin/env bash
# Deploy or update the chill6 Lounge on a Linux host (sumo). Run from the unpacked deploy bundle
# (made by deploy/bundle.sh), as the service user, with Node 22.11.0 first on PATH.
#
#   APP=~/apps/lounge PORT=3110 ./deploy/deploy.sh
#
# Public URL: https://chill6.space/lounge/, served by workers/lounge-proxy over Workers VPC (tunnel `lounge`).
# The Lounge has no hostname of its own.
#
# Layout: $APP/worldkit (git checkout, built), $APP/world (db + assets), $APP/lounge.hyp.
# Secrets (JWT_SECRET, ADMIN_CODE) are generated once into $APP/worldkit/.env (mode 600) and never printed.
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"          # worlds/lounge inside the bundle
APP="${APP:-$HOME/apps/lounge}"
PORT="${PORT:-3110}"
PUBLIC_URL="${PUBLIC_URL:-https://chill6.space/lounge}"
WORLDKIT_REPO="${WORLDKIT_REPO:-https://github.com/rifkyputra/worldkit.git}"
WORLDKIT_REF="${WORLDKIT_REF:-main}"
WK="$APP/worldkit"

node -v | grep -qx 'v22.11.0' || { echo "need Node 22.11.0 on PATH (have $(node -v))" >&2; exit 1; }
mkdir -p "$APP"

# 1. worldkit checkout + build
if [ ! -d "$WK/.git" ]; then
  git clone --branch "$WORLDKIT_REF" "$WORLDKIT_REPO" "$WK"
else
  git -C "$WK" fetch --prune origin
  [ -z "$(git -C "$WK" status --porcelain --untracked-files=no)" ] || { echo "worldkit checkout has local changes" >&2; exit 1; }
  # this checkout is only the deployed copy: follow WORLDKIT_REF
  [ "$(git -C "$WK" rev-parse --abbrev-ref HEAD)" = "$WORLDKIT_REF" ] || git -C "$WK" checkout "$WORLDKIT_REF"
  git -C "$WK" merge --ff-only "origin/$WORLDKIT_REF"
fi
(cd "$WK" && npm ci --no-audit --no-fund && npm run build)

# 2. scene
install -m 644 "$HERE/lounge.hyp" "$APP/lounge.hyp"

# 3. .env (created once; secrets stay on this host)
if [ ! -f "$WK/.env" ]; then
  umask 077
  cat > "$WK/.env" <<EOF
WORLD=../world
PORT=$PORT
JWT_SECRET=$(openssl rand -hex 32)
ADMIN_CODE=$(openssl rand -hex 8)
OPEN_WORLD=false
SAVE_INTERVAL=60
PUBLIC_PLAYER_COLLISION=false
PUBLIC_MAX_UPLOAD_SIZE=12
ASSETS=local
SCENE_HYP=$APP/lounge.hyp
PHYSICS=off
EOF
  umask 022
  echo "wrote $WK/.env (ADMIN_CODE is in that file)"
fi
# public URLs follow PUBLIC_URL on every deploy (the page, socket and assets all live under it)
(
  umask 077
  for kv in "PUBLIC_WS_URL=${PUBLIC_URL/https:/wss:}/ws" "PUBLIC_API_URL=$PUBLIC_URL/api" "ASSETS_BASE_URL=$PUBLIC_URL/assets"; do
    key="${kv%%=*}"
    { grep -v "^$key=" "$WK/.env" || true; echo "$kv"; } > "$WK/.env.tmp"
    mv "$WK/.env.tmp" "$WK/.env"
  done
)

# 4. systemd user unit
UNIT="$HOME/.config/systemd/user/lounge.service"
mkdir -p "$(dirname "$UNIT")"
sed -e "s#@WK@#$WK#g" -e "s#@NODE@#$(command -v node)#g" "$HERE/deploy/lounge.service" > "$UNIT"
systemctl --user daemon-reload
systemctl --user enable lounge.service >/dev/null

# 5. first boot creates the db and installs the scene; config is written while stopped
systemctl --user stop lounge.service || true
if [ ! -f "$APP/world/db.sqlite" ]; then
  systemctl --user start lounge.service
  for _ in $(seq 1 60); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 1; done
  systemctl --user stop lounge.service
fi
# spawn from the island build; settings incl. toneMapping none (the island's colours are baked for it)
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
AVATAR_URL="asset://$(sha256 "$HERE/models/avatars/cowok.vrm").vrm"
SETTINGS=$(printf '{"title":"chill6 Lounge","desc":"Pulau santai chill6: duduk, ngobrol, lihat senja.","avatar":{"type":"avatar","name":"cowok.vrm","url":"%s"},"playerLimit":20,"ao":false,"customAvatars":false,"toneMapping":"none"}' "$AVATAR_URL")
(cd "$WK" && npm run -s world:config -- set spawn "@$HERE/models/spawn.json" && npm run -s world:config -- set settings "$SETTINGS")
systemctl --user start lounge.service
for _ in $(seq 1 60); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 1; done
curl -fsS -o /dev/null -w "lounge http %{http_code}\n" "http://127.0.0.1:$PORT/"
journalctl --user -u lounge.service -n 50 --no-pager | grep '\[scene\]' | tail -1
