-- Read-only access to the TERYT tables for the role teryt_reader (google_sql_user.teryt_reader in
-- infra/envs/local/teryt.tf). scripts/teryt-load.ts runs this file as postgres in the teryt database;
-- it is safe to run again.
--
-- The role gets SELECT and nothing that writes. Floci gives a new role CREATE on the database and on
-- the public schema, so both are taken back here. TEMPORARY is granted to PUBLIC by default, so it
-- cannot be taken from one role. The role settings below are a second guard, not the enforcement: the
-- privileges are.

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO teryt_reader', current_database());
  EXECUTE format('REVOKE CREATE ON DATABASE %I FROM teryt_reader', current_database());
END
$$;

-- Floci grants the role USAGE and CREATE on the public schema.
REVOKE ALL ON SCHEMA public FROM teryt_reader;
GRANT USAGE ON SCHEMA teryt TO teryt_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA teryt TO teryt_reader;
-- Tables created later by the loading role (a reload after a schema change) stay readable.
ALTER DEFAULT PRIVILEGES FOR ROLE teryt IN SCHEMA teryt GRANT SELECT ON TABLES TO teryt_reader;

ALTER ROLE teryt_reader SET default_transaction_read_only = on;
ALTER ROLE teryt_reader SET statement_timeout = '15s';
