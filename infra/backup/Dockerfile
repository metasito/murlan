# pg_dump and pg_restore of exactly production's Postgres, plus what the repo's backup scripts need.
# Built by infra/install-backups.sh, which passes deploy/runtime.json's postgresImage.
ARG POSTGRES_IMAGE
FROM ${POSTGRES_IMAGE}
RUN apk add --no-cache nodejs rclone
WORKDIR /w
COPY scripts/backup-encrypted.mjs scripts/restore-verify.mjs scripts/backupOps.mjs scripts/backupNaming.mjs scripts/
COPY deploy/runtime.json deploy/
COPY infra/backup/run.sh /usr/local/bin/murlan-backup
ENTRYPOINT ["sh", "/usr/local/bin/murlan-backup"]
