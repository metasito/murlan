-- The login Grafana reads the database with. No column holding a password, token, e-mail address
-- or hand of cards is granted; the last five tables hold no such column and are granted whole.
-- Text players type, and crash messages, can still quote anything. secrets.sh sets its password.
-- Run again after the database is recreated: grants go with it.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grafana_ro') THEN CREATE ROLE grafana_ro; END IF;
END $$;
ALTER ROLE grafana_ro LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 5;
ALTER ROLE grafana_ro SET default_transaction_read_only = on;
ALTER ROLE grafana_ro SET statement_timeout = '5s';

GRANT USAGE ON SCHEMA public TO grafana_ro;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM grafana_ro;
GRANT SELECT (id, username, created_at, last_seen, email_verified_at, suspended_at, is_admin) ON users TO grafana_ro;
GRANT SELECT (id, user_id, finished_at, game_mode, placement, player_count, points, rating_delta, abandoned) ON round_history TO grafana_ro;
GRANT SELECT (id, status, game_mode, visibility, created_at) ON rooms TO grafana_ro;
GRANT SELECT (user_id, season, rating, rounds, updated_at) ON user_ratings TO grafana_ro;
GRANT SELECT (id, user_id, occurred_at, app_version, platform, screen, message, stack, fingerprint) ON client_errors TO grafana_ro;
GRANT SELECT ON usage_daily, error_groups, error_group_users, bug_reports, player_reports TO grafana_ro;
