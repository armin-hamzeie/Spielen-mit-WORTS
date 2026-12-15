#!/usr/bin/env bash
# One-time setup on the server: writes .env (mode 600) with a random database password.
# Usage (from the repo folder, e.g. /srv/newsite):
#   ADMIN_PHONE=09xxxxxxxxx WEB_ORIGIN=https://frage.ir bash deploy/server-init.sh
# Never commit .env. Add KAVENEGAR_API_KEY to it yourself afterwards (nano .env).
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

if [ -f .env ]; then
  echo ".env already exists; leaving it as is."
else
  phone="${ADMIN_PHONE:-}"
  if [ -z "$phone" ]; then read -rp "Admin mobile number (09xxxxxxxxx): " phone; fi
  [[ "$phone" =~ ^09[0-9]{9}$ ]] || { echo "Admin number must look like 09xxxxxxxxx"; exit 1; }
  pw="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  cat > .env <<ENV
# Frage production settings. Secrets live only here (chmod 600). Never commit this file.
WORTS_WEB_PORT=8100
WORTS_API_PORT=8101

POSTGRES_USER=worts
POSTGRES_PASSWORD=$pw
POSTGRES_DB=worts

WEB_ORIGIN=${WEB_ORIGIN:-https://frage.ir}
COOKIE_SECURE=${COOKIE_SECURE:-true}

ADMIN_PHONE=$phone

# Kavenegar SMS: login does not work until the API key is set here
KAVENEGAR_API_KEY=
KAVENEGAR_TEMPLATE=
KAVENEGAR_SENDER=

ANTHROPIC_API_KEY=
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:admin@frage.ir
ENV
  echo ".env written."
fi
chmod 600 .env
ls -l .env
