// The query tool of the teryt-assistant agent: the model writes SQL, which runs against the TERYT
// tables as a role that can only read (see data/schemas/teryt-access.sql). The guards live in
// sql-query.ts, shared with the other agents that read a database.
import { createQuerySql, openPostgres, type SqlRunner } from "./sql-query";

export type TerytRunner = SqlRunner;

export const createQueryTeryt = createQuerySql;

export const openTeryt = (
  env: Record<string, string | undefined>,
  timeoutMs?: number,
): TerytRunner => openPostgres(env, { variable: "TERYT_DATABASE_URL", label: "TERYT" }, timeoutMs);
