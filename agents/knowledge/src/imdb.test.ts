import { describe, expect, test } from "bun:test";

import { createQueryImdb, openImdb } from "./imdb";
import { createQuerySql } from "./sql-query";

test("query_imdb shares the guards of every database agent", () => {
  expect(createQueryImdb).toBe(createQuerySql);
});

describe("openImdb", () => {
  test("connects on the first query, not when it is created", async () => {
    const run = openImdb({});

    await expect(run("SELECT 1")).rejects.toThrow("IMDB_DATABASE_URL");
  });
});

// Needs a Postgres that this process can reach, for example
// `docker run -p 55432:5432 -e POSTGRES_PASSWORD=x postgres:17-alpine` and
// IMDB_TEST_DATABASE_URL=postgres://postgres:x@localhost:55432/postgres.
describe.skipIf(!process.env.IMDB_TEST_DATABASE_URL)("openImdb against Postgres", () => {
  const run = openImdb({ IMDB_DATABASE_URL: process.env.IMDB_TEST_DATABASE_URL }, 500);

  test("runs a SELECT", async () => {
    expect(await run("SELECT 1 AS one")).toEqual([{ one: 1 }]);
  });

  test("refuses a write: the transaction is read only", async () => {
    await expect(run("WITH x AS (SELECT 1) SELECT * INTO imdb_test_copy FROM x")).rejects.toThrow(
      "read-only",
    );
  });

  test("cancels a query that runs longer than the timeout", async () => {
    await expect(run("SELECT pg_sleep(5)")).rejects.toThrow("statement timeout");
  });
});
