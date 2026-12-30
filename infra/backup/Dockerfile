# pg_dump and pg_restore of exactly production's Postgres, plus what the repo's backup scripts need.
# Built by infra/install-backups.sh, which passes deploy/runtime.json's postgresImage.
ARG POSTGRES_IMAGE
FROM ${POSTGRES_IMAGE}
RUN apk add --no-cache nodejs rclone
WORKDIR /w
COPY scripts/database/backup-encrypted.mjs scripts/database/restore-verify.mjs scripts/database/backupOps.mjs scripts/database/backupNaming.mjs scripts/database/
COPY deploy/runtime.json deploy/
COPY infra/backup/run.sh /usr/local/bin/murlan-backup
ENTRYPOINT ["sh", "/usr/local/bin/murlan-backup"]
