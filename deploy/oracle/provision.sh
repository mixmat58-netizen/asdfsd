#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <domain> <email>"
  exit 1
fi

DOMAIN="$1"
EMAIL="$2"
APP_DIR="/opt/okmess"
RUN_USER="okmess"

export DEBIAN_FRONTEND=noninteractive

apt-get update -y
apt-get install -y ca-certificates curl gnupg lsb-release nginx certbot python3-certbot-nginx rsync tar openssl sudo

if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

id -u "$RUN_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$RUN_USER"
mkdir -p "$APP_DIR"
chown -R "$RUN_USER":"$RUN_USER" "$APP_DIR"

if [[ ! -f /tmp/okmess_bundle.tgz ]]; then
  echo "Bundle /tmp/okmess_bundle.tgz not found"
  exit 1
fi

rm -rf "$APP_DIR/okmess_client" "$APP_DIR/okmess_server"
tar -xzf /tmp/okmess_bundle.tgz -C "$APP_DIR"
chown -R "$RUN_USER":"$RUN_USER" "$APP_DIR"

cd "$APP_DIR/okmess_server"
if [[ -f package-lock.json ]]; then
  sudo -u "$RUN_USER" npm ci --omit=dev
else
  sudo -u "$RUN_USER" npm install --omit=dev
fi

JWT_SECRET=""
if [[ -f .env ]] && grep -q '^OKMESS_JWT_SECRET=' .env; then
  JWT_SECRET="$(grep '^OKMESS_JWT_SECRET=' .env | head -n1 | cut -d= -f2-)"
fi
if [[ -z "$JWT_SECRET" ]]; then
  JWT_SECRET="$(openssl rand -hex 32)"
fi

cat > /etc/okmess.env <<EOF
OKMESS_JWT_SECRET=$JWT_SECRET
OKMESS_HOST=127.0.0.1
OKMESS_PORT=5000
OKMESS_HTTPS=0
OKMESS_CLIENT_DIR=$APP_DIR/okmess_client
OKMESS_DATA_DIR=$APP_DIR/okmess_server
NODE_ENV=production
EOF
chmod 600 /etc/okmess.env

cat > /etc/systemd/system/okmess.service <<'EOF'
[Unit]
Description=okmess server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=okmess
Group=okmess
WorkingDirectory=/opt/okmess/okmess_server
EnvironmentFile=/etc/okmess.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=2
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/nginx/sites-available/okmess <<EOF
server {
  listen 80;
  listen [::]:80;
  server_name $DOMAIN;

  location / {
    proxy_pass http://127.0.0.1:5000;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
  }
}
EOF

ln -sf /etc/nginx/sites-available/okmess /etc/nginx/sites-enabled/okmess
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx
systemctl restart nginx

systemctl daemon-reload
systemctl enable okmess
systemctl restart okmess

certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect

systemctl restart nginx
systemctl restart okmess

echo "Deployed: https://$DOMAIN"
echo "Check status: systemctl status okmess --no-pager"
