# Infra

Scripts that build the server, run once by hand in the order of `docs/operations/OPERATIONS.md` § First-time setup.
Why it is built this way: `docs/operations/HOSTING.md`. What a release must meet is `deploy/runtime.json`.

| File | For |
| --- | --- |
| `setup-vm.sh` | A new machine: updates, firewall, kernel values, Coolify |
| `coolify-resources.sh` | Postgres, Valkey, the app, the tunnel, dumps, mail and proxy settings, in Coolify |
| `install-backups.sh`, `backup/` | The hourly encrypted backup and its restore check |
| `install-maintenance.sh` | Reboots by itself when a security update needs it, and tests weekly that a backup restores |
| `monitoring/` | Alerts, graphs and quick links, as a Coolify service: `secrets.sh` on the server, then `coolify-monitoring.mjs` (`OPERATIONS.md` § Monitoring) |
