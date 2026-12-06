import { describe, expect, test } from "bun:test";

import { createQuerySql } from "./sql-query";
import { createQueryTeryt, openTeryt } from "./teryt";

test("query_teryt shares the guards of every database agent", () => {
  expect(createQueryTeryt).toBe(createQuerySql);
});

describe("openTeryt", () => {
  test("connects on the first query, not when it is created", async () => {
    const run = openTeryt({});

    await expect(run("SELECT 1")).rejects.toThrow("TERYT_DATABASE_URL is required to query TERYT");
  });
});
