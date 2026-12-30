# Deploy

The contract between this code and whatever runs it, read by the server, the release workflow and the tests.
Releases also read these files at older commits, so they keep their paths.

| File | For |
| --- | --- |
| `runtime.json` | Versions, limits and the `launched` switch |
| `oldest-store-protocol` | The oldest store build still supported |
| `db-roles.sql` | The database's least-privilege roles (`docs/operations/DEPLOY-RUNBOOK.md` § Database roles) |
| `alerts.yml`, `alerts.test.yml` | Alert rules, for when something scrapes `/metrics` |
