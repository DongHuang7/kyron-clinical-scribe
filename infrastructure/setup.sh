#!/bin/bash
# EC2 setup script for Ubuntu 24.04 LTS
# Run as: sudo bash setup.sh YOUR_DOMAIN
set -euo pipefail

DOMAIN="${1:-}"
if [[ -z "$DOMAIN" ]]; then
  echo "Usage: sudo bash setup.sh your.domain.com"
  exit 1
fi

echo "=== [1/8] System update ==="
apt-get update -y && apt-get upgrade -y

echo "=== [2/8] Install dependencies ==="
apt-get install -y python3.12 python3.12-venv python3-pip nginx certbot python3-certbot-nginx \
  nodejs npm awscli git curl

echo "=== [3/8] Create app user ==="
id -u clinicalscribe &>/dev/null || useradd -m -s /bin/bash clinicalscribe

echo "=== [4/8] Clone and install backend ==="
APP_DIR="/opt/clinical-scribe"
mkdir -p "$APP_DIR"
chown clinicalscribe:clinicalscribe "$APP_DIR"

# Copy backend (assumes repo is already cloned alongside this script)
cp -r "$(dirname "$0")/../backend" "$APP_DIR/"
cd "$APP_DIR/backend"
python3.12 -m venv venv
./venv/bin/pip install --upgrade pip
./venv/bin/pip install -r requirements.txt

echo "=== [5/8] Build frontend ==="
cd "$(dirname "$0")/../frontend"
npm ci
npm run build
mkdir -p /var/www/clinical-scribe
cp -r dist/* /var/www/clinical-scribe/
chown -R www-data:www-data /var/www/clinical-scribe

echo "=== [6/8] Configure nginx ==="
sed "s/YOUR_DOMAIN_HERE/$DOMAIN/g" "$(dirname "$0")/../nginx/nginx.conf" > /etc/nginx/nginx.conf
nginx -t

echo "=== [7/8] Obtain SSL certificate ==="
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN" --redirect
systemctl reload nginx

echo "=== [8/8] Create systemd service ==="
cat > /etc/systemd/system/clinical-scribe.service << EOF
[Unit]
Description=Clinical Scribe FastAPI
After=network.target

[Service]
User=clinicalscribe
WorkingDirectory=$APP_DIR/backend
ExecStart=$APP_DIR/backend/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 2
Restart=on-failure
RestartSec=5
EnvironmentFile=$APP_DIR/.env.production
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable clinical-scribe
systemctl start clinical-scribe
systemctl enable nginx
systemctl start nginx

echo ""
echo "=== Setup complete ==="
echo "App: https://$DOMAIN"
echo "Next steps:"
echo "  1. Set environment in $APP_DIR/.env.production"
echo "  2. Run: cd $APP_DIR/backend && ./venv/bin/python -m app.seed"
echo "  3. Check logs: journalctl -u clinical-scribe -f"
