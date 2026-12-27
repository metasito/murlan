# The server and the web app it serves, for any host that runs a container (docs/DEPLOY-RUNBOOK.md
# § The container). tests/server/productionInstall.test.ts holds it to deploy/runtime.json.
FROM mirror.gcr.io/library/node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY patches patches
COPY scripts/postinstall.mjs scripts/
# --no-audit: the audit gate is CI's (tools/ci/audit-gate.mjs, audit.yml);
# auditing again here would fail image builds on advisories a PR already judged.
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run expo:web:build
RUN npm run server:build && node scripts/assemble-server.mjs /app

FROM mirror.gcr.io/library/node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app .
USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=3s --start-period=30s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 5000}/health/live`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Exec form: node is PID 1 and takes the host's SIGTERM itself.
CMD ["node", "server_dist/index.mjs"]
