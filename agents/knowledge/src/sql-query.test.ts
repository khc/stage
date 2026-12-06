import { describe, expect, test } from "bun:test";

import { createQuerySql, openPostgres, validateSql } from "./sql-query";

describe("validateSql", () => {
  test("accepts one SELECT or WITH statement, with or without a trailing semicolon or comments", () => {
    expect(validateSql("SELECT 1")).toBe("SELECT 1");
    expect(validateSql("  select 1 ;  ")).toBe("select 1");
    expect(validateSql("with x as (select 1 as a) select * from x;")).toBe(
      "with x as (select 1 as a) select * from x",
    );
    expect(validateSql("-- the best drama\nSELECT 1")).toContain("SELECT 1");
    expect(validateSql("/* c */ select 1")).toContain("select 1");
  });

  test("rejects an empty query, a second statement and anything that is not a SELECT", () => {
    expect(() => validateSql("   ")).toThrow("empty");
    expect(() => validateSql("SELECT 1; DROP TABLE imdb.title_basics")).toThrow("one statement");
    for (const sql of [
      "INSERT INTO imdb.title_ratings VALUES ('x', 1, 1)",
      "DROP TABLE imdb.title_basics",
      "EXPLAIN SELECT 1",
      "SET statement_timeout = 0",
      "selectx 1",
    ]) {
      expect(() => validateSql(sql)).toThrow("SELECT");
    }
  });
});

describe("createQuerySql", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ n: i }));

  test("runs the query wrapped in a row cap, with newlines so a trailing comment cannot swallow it", async () => {
    const seen: string[] = [];
    const query = createQuerySql(async (sql) => {
      seen.push(sql);
      return rows(2);
    });

    expect(await query({ sql: "SELECT 1 AS n -- the first" })).toEqual({
      rows: rows(2),
      truncated: false,
    });
    expect(seen[0]).toBe("SELECT * FROM (\nSELECT 1 AS n -- the first\n) AS q LIMIT 51");
  });

  test("returns at most 50 rows and says when there were more", async () => {
    const query = createQuerySql(async () => rows(51));
    const result = await query({ sql: "SELECT n FROM x" });

    expect((result as { rows: unknown[] }).rows).toHaveLength(50);
    expect(result).toMatchObject({ truncated: true });
  });

  test("returns a rejected query or a database error as data for the model to correct", async () => {
    const failing = createQuerySql(async () => {
      throw new Error('relation "imdb.nope" does not exist');
    });

    expect(await failing({ sql: "SELECT * FROM imdb.nope" })).toEqual({
      error: 'relation "imdb.nope" does not exist',
    });
    expect(await failing({ sql: "DELETE FROM imdb.title_basics" })).toMatchObject({
      error: expect.stringContaining("SELECT"),
    });
  });

  test("makes bigint values JSON-safe", async () => {
    const query = createQuerySql(async () => [{ votes: 2n ** 40n }]);

    expect(await query({ sql: "SELECT count(*) AS votes FROM x" })).toEqual({
      rows: [{ votes: "1099511627776" }],
      truncated: false,
    });
  });
});

describe("openPostgres", () => {
  test("connects on the first query, and names the variable and the database when the URL is missing", async () => {
    const run = openPostgres({}, { variable: "SOME_DATABASE_URL", label: "Something" });

    await expect(run("SELECT 1")).rejects.toThrow(
      "SOME_DATABASE_URL is required to query Something",
    );
  });
});
