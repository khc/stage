// psql plumbing shared by the loaders in scripts/ (imdb-load.ts, teryt-load.ts): the Cloud SQL instance
// Floci runs publishes no host port, so psql runs inside its container (`docker exec`). The database, the
// schema, the read access of the reader role and the indexes are created when they are missing.

export type Target = {
  container: string;
  // The role that owns the database and loads the data.
  user: string;
  db: string;
  schema: string;
  // The read-only role, created by Terraform.
  reader: string;
  // A table of the schema (`imdb.title_basics`): when it exists the schema is applied already.
  schemaProbe: string;
  schemaFile: URL;
  accessFile: URL;
  indexesFile: URL;
};

export type Log = (message: string) => void;

export const identifier = /^[a-z_][a-z0-9_]*$/;

// Runs a command and returns its output; the command's input is a string, a stream or nothing.
export const run = async (command: string[], input?: string | ReadableStream<Uint8Array>) => {
  const child = Bun.spawn(command, {
    stdin: typeof input === "string" ? new Blob([input]) : (input ?? "ignore"),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0)
    throw new Error(`${command.slice(0, 2).join(" ")} failed (${code}): ${err.trim()}`);
  return out.trim();
};

export const psqlCommand = (
  { container }: Pick<Target, "container">,
  user: string,
  db: string,
  extra: string[] = [],
) => [
  "docker",
  "exec",
  "-i",
  container,
  "psql",
  "-U",
  user,
  "-d",
  db,
  "-X",
  "-q",
  "-v",
  "ON_ERROR_STOP=1",
  ...extra,
];

export const query = (target: Pick<Target, "container">, user: string, db: string, sql: string) =>
  run(psqlCommand(target, user, db, ["-tA", "-c", sql]));

// The named indexes of an indexes file for one schema, and the tables they are on.
export const indexesOf = (sql: string, schema: string) =>
  [
    ...sql.matchAll(new RegExp(`CREATE INDEX IF NOT EXISTS (\\w+)\\s+ON ${schema}\\.(\\w+)`, "g")),
  ].map(([, name, table]) => ({ name: name!, table: table! }));

const fileName = (url: URL) => url.pathname.split("/").pop();

// The role is created with the instance (Terraform); the database is not, and the role must own it
// to create the schema in it.
export const ensureDatabase = async (target: Target, log: Log) => {
  const { user, db } = target;
  const exists = await query(
    target,
    "postgres",
    "postgres",
    `SELECT 1 FROM pg_database WHERE datname = '${db}'`,
  );
  if (exists) return;
  await query(target, "postgres", "postgres", `CREATE DATABASE ${db} OWNER ${user}`);
  log(`created database ${db}`);
};

export const ensureSchema = async (target: Target, log: Log) => {
  const { user, db } = target;
  if (await query(target, user, db, `SELECT to_regclass('${target.schemaProbe}')`)) return;
  const schema = await Bun.file(target.schemaFile).text();
  // One transaction, so a failure leaves no half-applied schema that the next run would skip.
  await run(psqlCommand(target, user, db, ["-1"]), schema);
  log(`applied data/schemas/${fileName(target.schemaFile)}`);
};

// The reader role is created by Terraform; until it exists there is nothing to grant to.
export const ensureAccess = async (target: Target, log: Log) => {
  const exists = await query(
    target,
    "postgres",
    "postgres",
    `SELECT 1 FROM pg_roles WHERE rolname = '${target.reader}'`,
  );
  if (!exists) {
    log(`role ${target.reader} does not exist yet (task tf:apply creates it): no access granted`);
    return;
  }
  const access = await Bun.file(target.accessFile).text();
  await run(psqlCommand(target, "postgres", target.db, ["-1"]), access);
  log(`granted read access to ${target.reader}`);
};

// Loading into indexed tables is far slower than building the indexes afterwards.
export const dropIndexes = async (target: Target, table: string) => {
  const sql = await Bun.file(target.indexesFile).text();
  for (const { name } of indexesOf(sql, target.schema).filter((index) => index.table === table)) {
    await query(target, "postgres", target.db, `DROP INDEX IF EXISTS ${target.schema}.${name}`);
  }
};

// Creates the indexes that are missing; one statement at a time, so an interrupted run keeps the
// ones it finished.
export const ensureIndexes = async (target: Target, log: Log) => {
  log("creating indexes (this takes a while on the full data)");
  await run(psqlCommand(target, "postgres", target.db), await Bun.file(target.indexesFile).text());
  log("indexes are in place");
};
