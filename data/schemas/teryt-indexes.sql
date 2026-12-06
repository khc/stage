-- Indexes for querying the TERYT tables (searching localities and streets by name, and joining
-- them to their municipality). scripts/teryt-load.ts creates them after the data is loaded and
-- drops the indexes of a table before it reloads that table, because loading into trigram indexes
-- row by row is far slower than building them afterwards. Every index is named and IF NOT EXISTS:
-- the loader finds the names in this file, and a rerun creates only what is missing.
--
-- The keys of simc (sym) and ulic (sym, sym_ul) are primary keys in teryt.sql, so they need no index
-- here.
--
-- Searching names without their Polish diacritics (Krakow, Msciwojow, Lodz) goes through
-- teryt.norm(text), which wraps unaccent, and the *_norm_trgm_idx indexes on teryt.norm(name):
--   WHERE teryt.norm(nazwa) ILIKE teryt.norm('%krakow%')
-- - unaccent is installed in the teryt schema, not in public: teryt_reader has no access to public
--   (data/schemas/teryt-access.sql) and could not call it there.
-- - It lives in this file, not in teryt.sql, because this file is run on every load and teryt.sql is
--   skipped once the schema exists, so only this file reaches a database that is already loaded.
-- - norm() is declared IMMUTABLE, which an index expression requires. unaccent is only STABLE
--   because its rules file can change; it does not change while the extension is installed, so
--   REINDEX the *_norm_trgm_idx indexes after a PostgreSQL upgrade.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA teryt;

CREATE OR REPLACE FUNCTION teryt.norm(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT teryt.unaccent('teryt.unaccent'::regdictionary, $1) $$;

CREATE INDEX IF NOT EXISTS terc_name_trgm_idx
  ON teryt.terc USING gin (nazwa gin_trgm_ops);
CREATE INDEX IF NOT EXISTS terc_norm_trgm_idx
  ON teryt.terc USING gin (teryt.norm(nazwa) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS terc_unit_idx ON teryt.terc (woj, pow, gmi);
CREATE INDEX IF NOT EXISTS simc_name_trgm_idx
  ON teryt.simc USING gin (nazwa gin_trgm_ops);
CREATE INDEX IF NOT EXISTS simc_norm_trgm_idx
  ON teryt.simc USING gin (teryt.norm(nazwa) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS simc_unit_idx ON teryt.simc (woj, pow, gmi);
CREATE INDEX IF NOT EXISTS ulic_name_trgm_idx
  ON teryt.ulic USING gin (nazwa_1 gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ulic_norm_trgm_idx
  ON teryt.ulic USING gin (teryt.norm(nazwa_1) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ulic_unit_idx ON teryt.ulic (woj, pow, gmi);
