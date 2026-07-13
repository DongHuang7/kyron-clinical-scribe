#!/bin/bash
# Deploy the app to EC2 after DNS has propagated
# Run from: ~/clinical-scribe/
# Usage: bash infrastructure/deploy_app.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/deploy_info.txt"
export PATH="$HOME/Library/Python/3.9/bin:$PATH"

echo "=== Deploying to $PUBLIC_IP (domain: $DOMAIN) ==="

# ── Package the app ─────────────────────────────────────────────────────────────
echo ""
echo "[1/5] Building frontend..."
cd "$(dirname "$SCRIPT_DIR")/frontend"
npm run build

echo ""
echo "[2/5] Packaging backend + built frontend..."
cd "$(dirname "$SCRIPT_DIR")"
tar --exclude='backend/venv' \
    --exclude='frontend/node_modules' \
    --exclude='frontend/dist' \
    --exclude='**/__pycache__' \
    --exclude='**/.DS_Store' \
    -czf /tmp/clinical-scribe.tar.gz \
    backend frontend infrastructure nginx

echo ""
echo "[3/5] Uploading to EC2..."
scp -i "$KEY_FILE" -o StrictHostKeyChecking=no \
  /tmp/clinical-scribe.tar.gz \
  ubuntu@${PUBLIC_IP}:/tmp/clinical-scribe.tar.gz

# Also upload the built frontend separately
scp -i "$KEY_FILE" -o StrictHostKeyChecking=no -r \
  frontend/dist \
  ubuntu@${PUBLIC_IP}:/tmp/frontend-dist

echo ""
echo "[4/5] Running remote setup on EC2..."
ssh -i "$KEY_FILE" -o StrictHostKeyChecking=no ubuntu@${PUBLIC_IP} bash << REMOTE
set -euo pipefail

# Unpack
mkdir -p /opt/clinical-scribe
tar -xzf /tmp/clinical-scribe.tar.gz -C /opt/clinical-scribe --strip-components=0

# Install system packages
export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -y -q
sudo apt-get install -y -q python3.12 python3.12-venv python3-pip nginx certbot python3-certbot-nginx awscli

# Create app user
sudo id -u clinicalscribe &>/dev/null || sudo useradd -m -s /bin/bash clinicalscribe

# Install Python deps
cd /opt/clinical-scribe/backend
sudo python3.12 -m venv venv
sudo ./venv/bin/pip install --upgrade pip -q
sudo ./venv/bin/pip install -r requirements.txt -q

# Install frontend
sudo mkdir -p /var/www/clinical-scribe
sudo cp -r /tmp/frontend-dist/* /var/www/clinical-scribe/
sudo chown -R www-data:www-data /var/www/clinical-scribe

# nginx config
sudo sed 's/YOUR_DOMAIN_HERE/${DOMAIN}/g' /opt/clinical-scribe/nginx/nginx.conf \
  | sudo tee /etc/nginx/nginx.conf > /dev/null
sudo nginx -t

# Systemd service
sudo tee /etc/systemd/system/clinical-scribe.service > /dev/null << 'SERVICE'
[Unit]
Description=Clinical Scribe FastAPI
After=network.target

[Service]
User=clinicalscribe
WorkingDirectory=/opt/clinical-scribe/backend
ExecStart=/opt/clinical-scribe/backend/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 2
Restart=on-failure
RestartSec=5
Environment=AWS_SECRET_NAME=clinical-scribe/prod
Environment=AWS_REGION=${REGION}
Environment=ENVIRONMENT=production
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
SERVICE

sudo chown -R clinicalscribe:clinicalscribe /opt/clinical-scribe
sudo systemctl daemon-reload
sudo systemctl enable clinical-scribe

# Certbot SSL
sudo certbot --nginx -d ${DOMAIN} --non-interactive --agree-tos \
  -m admin@${DOMAIN} --redirect

sudo systemctl start clinical-scribe
sudo systemctl restart nginx

echo "Remote setup complete!"
REMOTE

echo ""
echo "[5/5] Seeding database..."
ssh -i "$KEY_FILE" -o StrictHostKeyChecking=no ubuntu@${PUBLIC_IP} \
  "AWS_SECRET_NAME=clinical-scribe/prod AWS_REGION=${REGION} ENVIRONMENT=production \
   sudo -E /opt/clinical-scribe/backend/venv/bin/python -m app.seed"

echo ""
echo "================================================================"
echo "  Deployment complete!"
echo "  App live at: https://${DOMAIN}"
echo ""
echo "  Demo accounts:"
echo "    admin@clinic.com / Admin1!"
echo "    dr.chen@clinic.com / Provider1!"
echo "    dr.patel@clinic.com / Provider2!"
echo "    dr.okonkwo@clinic.com / Provider3!"
echo "================================================================"
