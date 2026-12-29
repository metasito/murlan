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
# V8's compiled code for what the server loads. With no env the server loads every module, then refuses to
# boot. Node finds the code only at the same path, under the same user and Node as here.
RUN install -d -o node /app/compile-cache \
  && cd /app && { NODE_COMPILE_CACHE=/app/compile-cache setpriv --reuid=node --regid=node --clear-groups node server_dist/index.mjs || true; } \
  && test -n "$(find compile-cache -type f -size +100k)" \
  && mv node_modules /server_modules

FROM mirror.gcr.io/library/node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214
ENV NODE_ENV=production NODE_COMPILE_CACHE=/app/compile-cache
WORKDIR /app
# First and apart: built on a warm cache, a release that changes no dependency pushes and pulls none of it.
COPY --from=build /server_modules node_modules
COPY --from=build /app .
# Last, so a new commit rebuilds no layer above it.
ARG COMMIT_SHA
ENV COMMIT_SHA=$COMMIT_SHA
USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=3s --start-period=30s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 5000}/health/live`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Exec form: node is PID 1 and takes the host's SIGTERM itself.
CMD ["node", "server_dist/index.mjs"]
