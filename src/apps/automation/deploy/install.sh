#!/bin/sh
# First installation only. Run as root from a staged bundle with a verified
# Linux node binary and bifang-review built for the target architecture.
set -eu
cd "$(dirname "$0")/.."
test "$(id -u)" = 0
for path in /etc/bifang /etc/systemd/system/bifang.service /usr/local/bin/bifang /var/lib/bifang /opt/bifang/cli.mjs; do
  if [ -e "$path" ]; then echo "Already exists: $path" >&2; exit 1; fi
done
if getent passwd bifang >/dev/null || [ -n "$(ss -lntH 'sport = :8787')" ]; then
  echo 'User bifang or port 8787 already in use' >&2
  exit 1
fi
install -d -m 0755 /opt/bifang/plugins
install -m 0755 node bifang-review /opt/bifang/
install -m 0644 cli.mjs server.mjs common.mjs queue.mjs briefing.mjs tracking.mjs followups.mjs personal.mjs conversation.mjs prompts.mjs oauth.mjs repair.mjs /opt/bifang/
install -m 0644 plugins/github.mjs plugins/gmail.mjs /opt/bifang/plugins/
install -m 0755 deploy/bifang /usr/local/bin/bifang
install -m 0644 deploy/bifang.service /etc/systemd/system/bifang.service
systemd-analyze verify /etc/systemd/system/bifang.service
install -d -m 0700 /etc/bifang
umask 077
{
  printf 'AUTOMATION_ADMIN_TOKEN='
  openssl rand -hex 32
  cat <<'CONFIG'
AUTOMATION_DIR=/var/lib/bifang
AUTOMATION_PORT=8787
AUTOMATION_HOST=127.0.0.1
AUTOMATION_TIMEZONE=Asia/Shanghai
AUTOMATION_DAILY_DIGEST_HOUR=8
GITHUB_AUTO_REVIEW=false
BIFANG_REVIEW_BIN=/opt/bifang/bifang-review
CONFIG
} > /etc/bifang/automation.env
systemctl daemon-reload
systemctl enable --now bifang.service
