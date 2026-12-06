import { expect, test } from "bun:test";

import { indexesOf } from "@stage/scripts/psql";
import { parseArgs } from "citty";

import { argsDef, datasets, dropBlankLines, loadSql, toOptions } from "./teryt-load";

const sqlFile = (name: string) =>
  Bun.file(new URL(`../data/schemas/${name}`, import.meta.url)).text();
const schema = await sqlFile("teryt.sql");
const tableBlock = (table: string) =>
  schema.slice(schema.indexOf(`CREATE TABLE teryt.${table} (`)).split(");")[0]!;
const options = (args: string[]) => toOptions(parseArgs(args, argsDef));

test("every TERYT file has a table in data/schemas/teryt.sql with the columns it loads, in order", () => {
  expect(datasets.map(({ file }) => file)).toEqual([
    "wmrodz.zip",
    "terc.zip",
    "simc.zip",
    "ulic.zip",
  ]);
  for (const { table, columns } of datasets) {
    const block = tableBlock(table);
    expect(block).toContain(`CREATE TABLE teryt.${table}`);
    const declared = [...block.matchAll(/^ {2}(\w+)\s+(?:text|date)\b/gm)].map(([, name]) => name);
    expect(declared).toEqual(columns);
  }
});

test("the columns are the CSV headers in snake_case", () => {
  const columns = Object.fromEntries(datasets.map(({ table, columns }) => [table, columns]));
  expect(columns.terc).toEqual(["woj", "pow", "gmi", "rodz", "nazwa", "nazwa_dod", "stan_na"]);
  expect(columns.simc).toEqual([
    "woj",
    "pow",
    "gmi",
    "rodz_gmi",
    "rm",
    "mz",
    "nazwa",
    "sym",
    "sympod",
    "stan_na",
  ]);
  expect(columns.ulic).toEqual([
    "woj",
    "pow",
    "gmi",
    "rodz_gmi",
    "sym",
    "sym_ul",
    "cecha",
    "nazwa_1",
    "nazwa_2",
    "stan_na",
  ]);
  expect(columns.wmrodz).toEqual(["rm", "nazwa_rm", "stan_na"]);
});

test("the keys of simc and ulic are primary keys (the full files hold no duplicate)", () => {
  expect(tableBlock("simc")).toMatch(/\bsym\s+text PRIMARY KEY/);
  expect(tableBlock("ulic")).toContain("PRIMARY KEY (sym, sym_ul)");
  expect(tableBlock("wmrodz")).toMatch(/\brm\s+text PRIMARY KEY/);
});

test("a file is copied into its table in one transaction, with quotes kept as data", () => {
  const sql = loadSql(datasets.find(({ table }) => table === "terc")!);

  expect(sql).toStartWith("BEGIN;\nTRUNCATE teryt.terc;\n");
  expect(sql).toContain(
    "COPY teryt.terc (woj, pow, gmi, rodz, nazwa, nazwa_dod, stan_na) FROM STDIN",
  );
  expect(sql).toContain("DELIMITER ';'");
  expect(sql).toContain("ENCODING 'UTF8'");
  expect(sql).toContain("NULL ''");
  // A double quote is data in SIMC and ULIC (Mazewo Dworskie"B"), so it must not be the CSV quote.
  expect(sql).toContain("QUOTE E'\\b'");
  expect(sql).not.toContain(`QUOTE '"'`);
  expect(sql).toEndWith("COMMIT;\n");
});

// psql ends a COPY at a line that is exactly \. and then runs what follows as commands, so the
// data must never share a channel with the SQL: the SQL is one -c string and stdin is the data only.
test("the SQL holds no end-of-data marker, since the data arrives on stdin alone", () => {
  for (const dataset of datasets) {
    expect(loadSql(dataset).split("\n")).not.toContain("\\.");
  }
});

test("options default to the Floci instance and reject unknown datasets and unsafe names", () => {
  expect(options([])).toMatchObject({
    container: "floci-gcp-cloudsql-floci-local-stage--teryt--db-lcl",
    user: "teryt",
    db: "teryt",
    dir: ".cache/teryt",
    data: true,
    indexes: true,
  });
  expect(options([]).only).toHaveLength(4);
  expect(options(["--only", "simc,terc"]).only.map((d) => d.table)).toEqual(["simc", "terc"]);
  expect(() => options(["--only", "nts"])).toThrow("Unknown dataset: nts");
  expect(() => options(["--db", "x; DROP DATABASE y"])).toThrow("--db");
  expect(() => options(["--user", "Teryt"])).toThrow("--user");
});

test("--no-data and --no-indexes switch their steps off, and --no-data excludes --only", () => {
  expect(options(["--no-data"]).data).toBe(false);
  expect(options(["--no-indexes"]).indexes).toBe(false);
  expect(() => options(["--no-data", "--only", "terc"])).toThrow(
    "--no-data cannot be combined with --only",
  );
});

test("the indexes are named, rerunnable and on loaded tables", async () => {
  const sql = await sqlFile("teryt-indexes.sql");
  const statements = sql.match(/CREATE INDEX[^;]*;/g) ?? [];

  expect(statements.length).toBeGreaterThan(0);
  for (const statement of statements) expect(statement).toMatch(/CREATE INDEX IF NOT EXISTS \w+/);
  expect(sql).toContain("CREATE EXTENSION IF NOT EXISTS pg_trgm");
  expect(indexesOf(sql, "teryt")).toHaveLength(statements.length);
  for (const { table } of indexesOf(sql, "teryt")) {
    expect(datasets.map((d) => d.table)).toContain(table);
  }
});

test("the indexes file installs unaccent in the teryt schema and an immutable norm() before any index", async () => {
  const sql = await sqlFile("teryt-indexes.sql");
  const firstIndex = sql.indexOf("CREATE INDEX");
  const extension = sql.indexOf("CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA teryt");
  const norm = sql.indexOf("CREATE OR REPLACE FUNCTION teryt.norm(text)");

  expect(extension).toBeGreaterThan(-1);
  expect(norm).toBeGreaterThan(extension);
  expect(firstIndex).toBeGreaterThan(norm);
  expect(sql.slice(norm, firstIndex)).toMatch(/\bIMMUTABLE\b/);
});

test("every normalized trigram index is on teryt.norm() of a name column of a loaded table", async () => {
  const sql = await sqlFile("teryt-indexes.sql");
  const statements = (sql.match(/CREATE INDEX[^;]*;/g) ?? []).filter((statement) =>
    statement.includes("_norm_trgm_idx"),
  );

  expect(statements.map((statement) => statement.match(/EXISTS (\w+)/)?.[1])).toEqual([
    "terc_norm_trgm_idx",
    "simc_norm_trgm_idx",
    "ulic_norm_trgm_idx",
  ]);
  for (const statement of statements) {
    expect(statement).toMatch(/USING gin \(teryt\.norm\(nazwa(?:_1)?\) gin_trgm_ops\)/);
  }
});

test("the access file gives teryt_reader read access and nothing that writes", async () => {
  const access = await sqlFile("teryt-access.sql");
  const statements = access
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");

  expect(statements).toContain("GRANT SELECT ON ALL TABLES IN SCHEMA teryt TO teryt_reader");
  expect(statements).toContain("GRANT USAGE ON SCHEMA teryt TO teryt_reader");
  expect(statements).toContain("ALTER ROLE teryt_reader SET default_transaction_read_only = on");
  expect(statements).toContain("REVOKE CREATE ON DATABASE");
  expect(statements).toContain("REVOKE ALL ON SCHEMA public FROM teryt_reader");
  const withoutRevokes = statements.replace(/REVOKE[^;]*;/g, "");
  expect(withoutRevokes).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|CREATE|ALL PRIVILEGES)\b/);
});

const through = async (chunks: string[]) => {
  const source = new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  let out = "";
  for await (const part of source.pipeThrough(dropBlankLines())) out += part;
  return out;
};

// Every full file ends with a blank line (CRLF CRLF), which COPY reads as a row with missing columns.
test("dropBlankLines removes blank lines, keeps CRLF, and joins lines split across chunks", async () => {
  expect(await through(["a;b\r\n1;2\r\n\r\n"])).toBe("a;b\r\n1;2\r\n");
  expect(await through(["a;b\r", "\n1;", "2\r\n\r\n3;4\r\n", "\r\n"])).toBe(
    "a;b\r\n1;2\r\n3;4\r\n",
  );
  expect(await through(["a;b\n\nc;d"])).toBe("a;b\nc;d");
  expect(await through(["\r\n\n"])).toBe("");
});
