# LID Heart Center Management System — Hostinger Ubuntu 24.04 VPS Deployment Guide

This guide covers deploying **LID Heart Center Management System** on a **Hostinger KVM VPS running Ubuntu 24.04 LTS** behind Nginx HTTPS, with PostgreSQL bound locally, systemd process supervision, and automated daily PostgreSQL backups.

---

## 1. Server Preparation & Firewall (`ufw`)

Connect via SSH as a sudo user and update system packages:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git build-essential ca-certificates ufw fail2ban
```

Configure UFW to allow only SSH, HTTP (for ACME/redirect), and HTTPS (never expose ports `3000` or `5432` publicly):

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status verbose
```

---

## 2. Install Node.js 22 LTS & PostgreSQL

### Node.js 22 LTS
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # Expect v22.18+
npm -v
```

### PostgreSQL 16 (Ubuntu 24.04 Default)
```bash
sudo apt install -y postgresql postgresql-contrib
sudo systemctl enable --now postgresql
sudo systemctl status postgresql --no-pager
```

Confirm `pg_dump` and `pg_restore` exist:
```bash
which psql pg_dump pg_restore
```

Create a dedicated PostgreSQL user and database:
```bash
sudo -u postgres psql -c "CREATE USER dcms_user WITH PASSWORD 'REPLACE_WITH_STRONG_DB_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE dcms OWNER dcms_user ENCODING 'UTF8';"
```

Verify local connection:
```bash
PGPASSWORD='REPLACE_WITH_STRONG_DB_PASSWORD' psql -h 127.0.0.1 -U dcms_user -d dcms -c "SELECT version();"
```

---

## 3. Application Directory, External Data Path & Code Deployment

Create a non-root service account and external persistent data folder (never store uploads or backups inside the app source directory):

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin dcms || true
sudo mkdir -p /opt/lid-dcms /var/lib/lid-dcms/data/{uploads,backups,logs}
sudo chown -R dcms:dcms /opt/lid-dcms /var/lib/lid-dcms
sudo chmod 750 /var/lib/lid-dcms/data /var/lib/lid-dcms/data/uploads /var/lib/lid-dcms/data/backups
```

Copy/deploy your repository files into `/opt/lid-dcms`, then install dependencies and build the frontend:

```bash
cd /opt/lid-dcms
sudo -u dcms npm ci
sudo -u dcms npm run lint
sudo -u dcms npm test
sudo -u dcms npm run build
```

---

## 4. Configure `.env` for Production Behind Nginx HTTPS

Generate a strong 96-character hex `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Create `/opt/lid-dcms/.env` (restrict permissions with `chmod 600`):

```ini
NODE_ENV=production
PORT=3000
BIND_HOST=127.0.0.1

# Public HTTPS origin served by Nginx
FRONTEND_URL=https://clinic.lidheartcenter.com
CORS_ORIGINS=

# Required when behind Nginx TLS reverse proxy
TRUST_PROXY=true
COOKIE_SECURE=true

SESSION_SECRET=<paste_96_char_hex_secret>
SESSION_TTL_HOURS=12

PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=dcms
PGUSER=dcms_user
PGPASSWORD=REPLACE_WITH_STRONG_DB_PASSWORD
PGSSL=disable
PGPOOL_MAX=20

DCMS_DATA_DIR=/var/lib/lid-dcms/data
AUTO_BACKUP_ENABLED=false
AUTO_BACKUP_HOUR=2
BACKUP_RETENTION_DAYS=30
MIN_BACKUP_FREE_BYTES=33554432
PG_BIN_DIR=
```

Set file ownership and permissions:
```bash
sudo chown dcms:dcms /opt/lid-dcms/.env
sudo chmod 600 /opt/lid-dcms/.env
```

> Note: Keeping `BIND_HOST=127.0.0.1` ensures the Node server is only reachable locally through Nginx on HTTPS (`443`). Do not expose port `3000` directly to the Internet.

---

## 5. Initialize PostgreSQL Schema, Seeds & Super Admin

```bash
cd /opt/lid-dcms
sudo -u dcms npm run db:migrate
sudo -u dcms npm run db:seed
sudo -u dcms npm run admin:create -- \
  --username sysadmin \
  --full-name "System Administrator" \
  --email "admin@lidheartcenter.com" \
  --password "REPLACE_WITH_STRONG_ADMIN_PASSWORD"
```

---

## 6. Run as a Managed `systemd` Service

Create `/etc/systemd/system/lid-dcms.service`:

```ini
[Unit]
Description=LID Heart Center Management System
After=network.target postgresql.service
Requires=postgresql.service

[Service]
Type=simple
User=dcms
Group=dcms
WorkingDirectory=/opt/lid-dcms
EnvironmentFile=/opt/lid-dcms/.env
ExecStart=/usr/bin/node /opt/lid-dcms/node_modules/.bin/tsx /opt/lid-dcms/server.ts
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/lib/lid-dcms/data
StandardOutput=journal
StandardError=journal
SyslogIdentifier=lid-dcms

[Install]
WantedBy=multi-user.target
```

Enable and verify:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now lid-dcms
sudo systemctl status lid-dcms --no-pager
curl -s http://127.0.0.1:3000/api/v1/ready
```

Expect `{"ok":true,"data":{"ready":true}}`.

---

## 7. Nginx Reverse Proxy + Let's Encrypt HTTPS

Install Nginx and Certbot:
```bash
sudo apt install -y nginx certbot python3-certbot-nginx
```

Create `/etc/nginx/sites-available/lid-dcms`:

```nginx
server {
    listen 80;
    server_name clinic.lidheartcenter.com;

    client_max_body_size 10M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_read_timeout 60s;
    }
}
```

Enable the site and provision TLS certificates:
```bash
sudo ln -s /etc/nginx/sites-available/lid-dcms /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d clinic.lidheartcenter.com
```

Verify TLS redirect and readiness endpoint:
```bash
curl -fsS https://clinic.lidheartcenter.com/api/v1/ready
```

---

## 8. Daily Automated Backups (`systemd` Timer)

Create `/etc/systemd/system/lid-dcms-backup.service`:

```ini
[Unit]
Description=LID Heart Center Daily PostgreSQL Backup
After=postgresql.service

[Service]
Type=oneshot
User=dcms
Group=dcms
WorkingDirectory=/opt/lid-dcms
EnvironmentFile=/opt/lid-dcms/.env
ExecStart=/usr/bin/node /opt/lid-dcms/node_modules/.bin/tsx /opt/lid-dcms/server/database/backup.ts --trigger=scheduled
```

Create `/etc/systemd/system/lid-dcms-backup.timer`:

```ini
[Unit]
Description=Run LID Heart Center Daily PostgreSQL Backup at 02:00

[Timer]
OnCalendar=*-*-* 02:00:00
Persistent=true

[Install]
WantedBy=timers.target
```

Enable and test immediately:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now lid-dcms-backup.timer
sudo systemctl start lid-dcms-backup.service
sudo journalctl -u lid-dcms-backup.service -n 20 --no-pager
ls -lh /var/lib/lid-dcms/data/backups/
```

For full off-host disaster recovery (including syncing `/var/lib/lid-dcms/data/uploads/` and `.dump` files off-server), follow [`BACKUP_RESTORE_GUIDE.md`](./BACKUP_RESTORE_GUIDE.md).
