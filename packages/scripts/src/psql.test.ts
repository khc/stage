import { expect, test } from "bun:test";

import { identifier, indexesOf, psqlCommand, type Target } from "./psql";

const target: Target = {
  container: "box",
  user: "u",
  db: "d",
  schema: "s",
  reader: "r",
  schemaProbe: "s.t",
  schemaFile: new URL("file:///schema.sql"),
  accessFile: new URL("file:///access.sql"),
  indexesFile: new URL("file:///indexes.sql"),
};

test("indexesOf finds named indexes of one schema with their tables", () => {
  const sql = `
    CREATE INDEX IF NOT EXISTS a_idx ON s.one USING gin (x);
    CREATE INDEX IF NOT EXISTS b_idx
      ON s.two (y);
    CREATE INDEX IF NOT EXISTS c_idx ON other.three (z);`;
  expect(indexesOf(sql, "s")).toEqual([
    { name: "a_idx", table: "one" },
    { name: "b_idx", table: "two" },
  ]);
});

test("psqlCommand runs psql in the container with the user, database and extra arguments", () => {
  expect(psqlCommand(target, "me", "db", ["-c", "select 1"])).toEqual([
    "docker",
    "exec",
    "-i",
    "box",
    "psql",
    "-U",
    "me",
    "-d",
    "db",
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    "select 1",
  ]);
});

test("identifier accepts plain snake_case names only", () => {
  expect(identifier.test("teryt_reader")).toBe(true);
  for (const bad of ["Imdb", "a-b", "a;b", "1a", "", "a b"])
    expect(identifier.test(bad)).toBe(false);
});
