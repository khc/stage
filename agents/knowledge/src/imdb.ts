// The query tool of the imdb-assistant agent: the model writes SQL, which runs against the IMDb
// tables as a role that can only read (see data/schemas/imdb-access.sql). The guards live in
// sql-query.ts, shared with the other agents that read a database.
import { createQuerySql, openPostgres, type SqlRunner } from "./sql-query";

export { validateSql } from "./sql-query";

export type ImdbRunner = SqlRunner;

export const createQueryImdb = createQuerySql;

export const openImdb = (env: Record<string, string | undefined>, timeoutMs?: number): ImdbRunner =>
  openPostgres(env, { variable: "IMDB_DATABASE_URL", label: "IMDb" }, timeoutMs);
