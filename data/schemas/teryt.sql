-- TERYT, the Polish national register of the territorial division (GUS, https://eteryt.stat.gov.pl),
-- for PostgreSQL. Source: the official full files ("pliki pełne", CSV) of the registers TERC (units
-- of the division), SIMC (localities), ULIC (streets) and the WMRODZ dictionary of locality types.
-- Reuse of GUS data requires naming the source and the date of the data, and saying when it was
-- processed: https://bip.stat.gov.pl/kontakt/ponowne-wykorzystywanie-informacji-sektora-publicznego/
--
-- One table per file, named after it (SIMC_Urzedowy_<date>.csv -> teryt.simc). The CSV files are
-- semicolon separated, UTF-8 with a BOM and CRLF line ends, with a header row; an empty field is null.
-- scripts/teryt-load.ts loads them (bun scripts/teryt-load.ts), after scripts/teryt-download.ts has
-- downloaded them.
--
-- Double quotes are data here, not CSV quoting: SIMC has `Mazewo Dworskie"B"`, ULIC has
-- `Lewińskiego "Chuchry"` and a field that is `"Grota"`. COPY in csv mode with the usual quote
-- character would drop them, so load with a quote character that never occurs:
--   COPY ... FROM STDIN (FORMAT csv, HEADER, DELIMITER ';', QUOTE E'\b', ESCAPE E'\b', NULL '')
--
-- Code columns are text: the leading zeros are part of the code. stan_na is the date of the data
-- (a row can carry a date later than the file's other rows). There are no foreign keys, and only key
-- columns that are never empty are constrained.

CREATE SCHEMA IF NOT EXISTS teryt;

-- Units of the division: voivodeships (woj), counties (woj + pow), municipalities (woj + pow + gmi +
-- rodz). The codes below a unit are empty in its row, so there is no primary key; the unique index
-- treats an empty code as ''.
CREATE TABLE teryt.terc (
  woj       text,
  pow       text,
  gmi       text,
  rodz      text,               -- type of the municipality
  nazwa     text,
  nazwa_dod text,               -- kind of unit: województwo, powiat, gmina miejska, ...
  stan_na   date
);

CREATE UNIQUE INDEX terc_code_key
  ON teryt.terc (woj, COALESCE(pow, ''), COALESCE(gmi, ''), COALESCE(rodz, ''));

-- Localities and their parts; sym is the identifier (unique in the full file of 2026-12-06), sympod
-- the identifier of the locality a part belongs to (equal to sym for a locality that is not a part).
CREATE TABLE teryt.simc (
  woj      text,
  pow      text,
  gmi      text,
  rodz_gmi text,
  rm       text,                -- type of locality, see wmrodz
  mz       text,                -- has a name of a municipality part (0/1)
  nazwa    text,
  sym      text PRIMARY KEY,
  sympod   text,
  stan_na  date
);

-- Streets; sym_ul is the street identifier within the locality sym (the pair is unique in the full
-- file of 2026-12-06), cecha the kind (ul., al., pl., ...).
CREATE TABLE teryt.ulic (
  woj      text,
  pow      text,
  gmi      text,
  rodz_gmi text,
  sym      text,
  sym_ul   text,
  cecha    text,
  nazwa_1  text,
  nazwa_2  text,                -- the second part of the name, often empty
  stan_na  date,
  PRIMARY KEY (sym, sym_ul)
);

-- Dictionary of the types of locality (simc.rm).
CREATE TABLE teryt.wmrodz (
  rm       text PRIMARY KEY,
  nazwa_rm text,
  stan_na  date
);
