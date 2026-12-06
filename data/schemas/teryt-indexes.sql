-- Indexes for querying the TERYT tables (searching localities and streets by name, and joining
-- them to their municipality). scripts/teryt-load.ts creates them after the data is loaded and
-- drops the indexes of a table before it reloads that table, because loading into trigram indexes
-- row by row is far slower than building them afterwards. Every index is named and IF NOT EXISTS:
-- the loader finds the names in this file, and a rerun creates only what is missing.
--
-- The keys of simc (sym) and ulic (sym, sym_ul) are primary keys in teryt.sql, so they need no index
-- here.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS terc_name_trgm_idx
  ON teryt.terc USING gin (nazwa gin_trgm_ops);
CREATE INDEX IF NOT EXISTS terc_unit_idx ON teryt.terc (woj, pow, gmi);
CREATE INDEX IF NOT EXISTS simc_name_trgm_idx
  ON teryt.simc USING gin (nazwa gin_trgm_ops);
CREATE INDEX IF NOT EXISTS simc_unit_idx ON teryt.simc (woj, pow, gmi);
CREATE INDEX IF NOT EXISTS ulic_name_trgm_idx
  ON teryt.ulic USING gin (nazwa_1 gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ulic_unit_idx ON teryt.ulic (woj, pow, gmi);
