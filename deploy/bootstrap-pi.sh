#!/usr/bin/env bash
# One-time Pi setup for roastd. Idempotent; run as the service user (passwordless sudo).
# Usage (stage in the admin's home, not /tmp: other users can write to /tmp):
#   ssh pi 'mkdir -p ~/deploy-stage' && scp deploy/{bootstrap-pi.sh,post-receive,pre-receive,roaster-state,roastd.service} pi:deploy-stage/
#   ssh pi 'bash ~/deploy-stage/bootstrap-pi.sh'
set -euo pipefail
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"

if ! node -v 2>/dev/null | grep -q '^v24\.'; then
  echo "== installing Node 24 (NodeSource)"
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
sudo apt-get install -y build-essential   # fallback for native modules without an arm64 prebuild
sudo apt-get install -y fonts-dejavu-core   # the PNG chart renders its text with DejaVu Sans

echo "== group roastd"
sudo groupadd -f roastd
sudo usermod -aG roastd "$USER"

echo "== releases dir /opt/roastd"
sudo install -d -o "$USER" -g "$(id -gn)" -m 755 /opt/roastd

echo "== deploy repo ~/roaster_tools.git"
[ -d "$HOME/roaster_tools.git" ] || git init --bare -b main "$HOME/roaster_tools.git"
for hook in roaster-state pre-receive post-receive; do
  install -m 755 "$SRC_DIR/$hook" "$HOME/roaster_tools.git/hooks/$hook"
done

echo "== config and data dirs"
mkdir -p "$HOME/.config/roastd" "$HOME/.local/share/roastd"
if [ ! -f "$HOME/.config/roastd/config.yaml" ]; then
  printf 'machine:\n  profile: simulator\n  port: sim\n' > "$HOME/.config/roastd/config.yaml"
fi

echo "== systemd unit"
# The unit's ExecStart points into /opt/roastd/current. Installing it before a build exists there would replace a
# working unit with one whose ExecStart is missing and take roastd down, so wait for the first /opt deploy: the
# post-receive hook installs the unit (and enables it) after a successful build.
if [ -f /opt/roastd/current/apps/roastd/dist/cli.js ]; then
  sed "s/^User=.*/User=$(id -un)/" "$SRC_DIR/roastd.service" | sudo tee /etc/systemd/system/roastd.service >/dev/null
  sudo systemctl daemon-reload
  sudo systemctl enable roastd
else
  echo "   no build in /opt/roastd yet: the first deploy (git push pi ...) will install the unit"
fi

echo "== done: node $(node -v), roastd $(systemctl is-enabled roastd 2>/dev/null || echo 'not installed yet')"
