#!/usr/bin/env bash
# ==============================================================================
# JayTech ISP Manager — Encrypted Off-Box PostgreSQL Backup Script
# ==============================================================================
# Dumps PostgreSQL via Docker Compose, compresses + encrypts with `age` or `gpg`
# without leaving unencrypted archives on disk, rotates local encrypted backups,
# and optionally uploads to Backblaze B2 / Cloudflare R2 via `rclone`.
#
# Required environment variables (can be placed in /etc/jaytech-backup.env):
#   BACKUP_DIR=/var/backups/jaytech-postgres
#   BACKUP_CIPHER=age                         # "age" (recommended) or "gpg"
#   BACKUP_AGE_RECIPIENT=age1...              # required when BACKUP_CIPHER=age
#   BACKUP_GPG_RECIPIENT=ops@example.com      # or BACKUP_GPG_PASSPHRASE_FILE=/etc/jaytech-backup.pass
#
# Optional environment variables:
#   COMPOSE_PROJECT_DIR="/opt/jaytech-isp-manager"
#   POSTGRES_DB=jaytech
#   POSTGRES_USER=jaytech
#   BACKUP_RETENTION_DAYS=14
#   BACKUP_RCLONE_DEST="r2:jaytech-backups/postgres"
#
# Cron example (run daily at 02:15 local time):
#   15 2 * * * set -a && . /etc/jaytech-backup.env && set +a && /opt/jaytech-isp-manager/deploy/backup-postgres.sh >> /var/log/jaytech-backup.log 2>&1
#
# Systemd timer usage:
#   /etc/systemd/system/jaytech-backup.service:
#     [Service]
#     Type=oneshot
#     EnvironmentFile=/etc/jaytech-backup.env
#     ExecStart=/opt/jaytech-isp-manager/deploy/backup-postgres.sh
#
#   /etc/systemd/system/jaytech-backup.timer:
#     [Timer]
#     OnCalendar=*-*-* 02:15:00
#     Persistent=true
#     [Install]
#     WantedBy=timers.target
# ==============================================================================

set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_PROJECT_DIR="${COMPOSE_PROJECT_DIR:-$(cd "${SCRIPT_DIR}/.." && pwd)}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/jaytech-postgres}"
BACKUP_CIPHER="${BACKUP_CIPHER:-age}"
POSTGRES_DB="${POSTGRES_DB:-jaytech}"
POSTGRES_USER="${POSTGRES_USER:-jaytech}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_RCLONE_DEST="${BACKUP_RCLONE_DEST:-}"

mkdir -p "${BACKUP_DIR}"
WORK_DIR="$(mktemp -d "${BACKUP_DIR}/.tmp-backup-XXXXXX")"
cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT INT TERM

TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
HOST_TAG="$(hostname -s 2>/dev/null || echo "ubuntu")"
RAW_ARCHIVE="${WORK_DIR}/jaytech-${HOST_TAG}-${POSTGRES_DB}-${TIMESTAMP}.sql.gz"

echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Starting PostgreSQL dump for '${POSTGRES_DB}'..."
docker compose --project-directory "${COMPOSE_PROJECT_DIR}" exec -T db \
  pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --no-owner --no-acl --clean --if-exists \
  | gzip -9 > "${RAW_ARCHIVE}"

if [[ ! -s "${RAW_ARCHIVE}" ]]; then
  echo "ERROR: pg_dump produced an empty archive" >&2
  exit 1
fi

case "${BACKUP_CIPHER}" in
  age)
    if [[ -z "${BACKUP_AGE_RECIPIENT:-}" ]]; then
      echo "ERROR: BACKUP_AGE_RECIPIENT must be set when BACKUP_CIPHER=age" >&2
      exit 1
    fi
    OUT_FILE="${BACKUP_DIR}/jaytech-${HOST_TAG}-${POSTGRES_DB}-${TIMESTAMP}.sql.gz.age"
    age -r "${BACKUP_AGE_RECIPIENT}" -o "${OUT_FILE}" "${RAW_ARCHIVE}"
    ;;
  gpg)
    OUT_FILE="${BACKUP_DIR}/jaytech-${HOST_TAG}-${POSTGRES_DB}-${TIMESTAMP}.sql.gz.gpg"
    if [[ -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
      gpg --batch --yes --trust-model always --encrypt --recipient "${BACKUP_GPG_RECIPIENT}" --output "${OUT_FILE}" "${RAW_ARCHIVE}"
    elif [[ -n "${BACKUP_GPG_PASSPHRASE_FILE:-}" && -f "${BACKUP_GPG_PASSPHRASE_FILE}" ]]; then
      gpg --batch --yes --pinentry-mode loopback --passphrase-file "${BACKUP_GPG_PASSPHRASE_FILE}" --symmetric --cipher-algo AES256 --output "${OUT_FILE}" "${RAW_ARCHIVE}"
    else
      echo "ERROR: Set BACKUP_GPG_RECIPIENT or BACKUP_GPG_PASSPHRASE_FILE when BACKUP_CIPHER=gpg" >&2
      exit 1
    fi
    ;;
  *)
    echo "ERROR: Unsupported BACKUP_CIPHER '${BACKUP_CIPHER}' (expected 'age' or 'gpg')" >&2
    exit 1
    ;;
esac

rm -f "${RAW_ARCHIVE}"
sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"
echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Encrypted backup written: ${OUT_FILE}"

if [[ -n "${BACKUP_RCLONE_DEST}" ]]; then
  echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Uploading encrypted backup to ${BACKUP_RCLONE_DEST}..."
  rclone copy "${OUT_FILE}" "${BACKUP_RCLONE_DEST}"
  rclone copy "${OUT_FILE}.sha256" "${BACKUP_RCLONE_DEST}"
fi

find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name "*.age" -o -name "*.gpg" -o -name "*.sha256" \) -mtime +"${BACKUP_RETENTION_DAYS}" -delete
echo "[$(date -u +"%Y-%m-%dT%H:%M:%SZ")] Backup and retention prune (> ${BACKUP_RETENTION_DAYS} days) completed."
