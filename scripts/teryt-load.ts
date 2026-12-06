import { rejectInput, rejectUnknownFlags } from "@stage/scripts/cli";
// Loads the TERYT full files (CSV inside the ZIPs that scripts/teryt-download.ts saves) into the
// PostgreSQL behind the Floci Cloud SQL instance `teryt`, using the schema in data/schemas/teryt.sql.
// Source: Główny Urząd Statystyczny, https://eteryt.stat.gov.pl (reuse needs the source and the date
// of the data named, and a note when the data was processed).
//
//   bun scripts/teryt-load.ts [--only terc,simc | --no-data] [--no-indexes] [--dir .cache/teryt]
//                             [--container NAME] [--user teryt] [--db teryt]
//
// Each CSV is streamed from its ZIP (`unzip -p`) into the stdin of `psql` and loaded in one
// transaction per table, so nothing is extracted to disk and an interrupted run leaves the table as it
// was. A rerun replaces the data. The instance publishes no host port, so psql runs inside its
// container (`docker exec`). The database, the schema, the read access of teryt_reader and the indexes
// are created when they are missing; the indexes of a table are dropped before it is reloaded.
import {
  dropIndexes,
  ensureAccess,
  ensureDatabase,
  ensureIndexes,
  ensureSchema,
  identifier,
  psqlCommand,
  query,
  run,
  type Target,
} from "@stage/scripts/psql";
import { type ArgsDef, defineCommand, type ParsedArgs, runMain } from "citty";
import { Listr } from "listr2";

export type Dataset = {
  // The ZIP in --dir that holds the CSV (the CSV's name carries the date, so it is found by suffix).
  file: string;
  table: string;
  // The columns, in file order.
  columns: string[];
};

// Smallest first, so a problem shows up early.
export const datasets: Dataset[] = [
  { file: "wmrodz.zip", table: "wmrodz", columns: ["rm", "nazwa_rm", "stan_na"] },
  {
    file: "terc.zip",
    table: "terc",
    columns: ["woj", "pow", "gmi", "rodz", "nazwa", "nazwa_dod", "stan_na"],
  },
  {
    file: "simc.zip",
    table: "simc",
    columns: ["woj", "pow", "gmi", "rodz_gmi", "rm", "mz", "nazwa", "sym", "sympod", "stan_na"],
  },
  {
    file: "ulic.zip",
    table: "ulic",
    columns: [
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
    ],
  },
];

// COPY in csv mode, with a quote character that never occurs: a double quote is data in SIMC and
// ULIC (Mazewo Dworskie"B"), and the default quote would drop it. An empty field is null. The file's
// BOM is in its header line, which HEADER discards.
const COPY_OPTIONS = String.raw`(FORMAT csv, HEADER, DELIMITER ';', QUOTE E'\b', ESCAPE E'\b', NULL '', ENCODING 'UTF8')`;

// The SQL that loads one file, as one string for `psql -c`; the data is the stdin of that psql. They
// must not share a channel: psql ends a COPY at a line that is exactly \. and runs what follows as
// commands, so data inside the SQL stream could run SQL and shell commands.
export const loadSql = ({ table, columns }: Dataset) => {
  const target = `teryt.${table}`;
  return `BEGIN;\nTRUNCATE ${target};\nCOPY ${target} (${columns.join(", ")}) FROM STDIN ${COPY_OPTIONS};\nCOMMIT;\n`;
};

export const argsDef = {
  only: { type: "string", description: "Comma separated datasets: wmrodz, terc, simc, ulic" },
  dir: { type: "string", description: "Directory with the ZIPs", default: ".cache/teryt" },
  container: {
    type: "string",
    description: "The Postgres container of the Cloud SQL instance",
    default: "floci-gcp-cloudsql-floci-local-stage--teryt--db-lcl",
  },
  user: { type: "string", description: "The role that owns the database", default: "teryt" },
  db: { type: "string", description: "The database", default: "teryt" },
  data: {
    type: "boolean",
    description: "Load the data (--no-data: database steps only)",
    default: true,
  },
  indexes: {
    type: "boolean",
    description: "Create the indexes (--no-indexes: skip)",
    default: true,
  },
} satisfies ArgsDef;

export type Options = {
  only: Dataset[];
  // Load the datasets; false runs the database steps (database, schema, access) only.
  data: boolean;
  // Create the indexes of data/schemas/teryt-indexes.sql after the loads.
  indexes: boolean;
  dir: string;
  container: string;
  user: string;
  db: string;
};

export const toOptions = (values: ParsedArgs<typeof argsDef>): Options => {
  for (const name of ["user", "db"] as const) {
    if (!identifier.test(values[name])) throw new Error(`--${name} must be a plain identifier`);
  }
  if (!values.data && values.only) throw new Error("--no-data cannot be combined with --only");
  const only = values.only
    ? values.only.split(",").map((table) => {
        const dataset = datasets.find((candidate) => candidate.table === table);
        if (!dataset) throw new Error(`Unknown dataset: ${table}`);
        return dataset;
      })
    : datasets;
  const { dir, container, user, db, data, indexes } = values;
  return { only, data, indexes, dir, container, user, db };
};

const schemaFile = (name: string) => new URL(`../data/schemas/${name}`, import.meta.url);

const targetOf = ({ container, user, db }: Options): Target => ({
  container,
  user,
  db,
  schema: "teryt",
  reader: "teryt_reader",
  schemaProbe: "teryt.terc",
  schemaFile: schemaFile("teryt.sql"),
  accessFile: schemaFile("teryt-access.sql"),
  indexesFile: schemaFile("teryt-indexes.sql"),
});

// The CSV inside a ZIP. The ZIP is tested first: a ZIP that cannot be read would stream nothing, and
// the load would then truncate the table and commit it empty.
const csvEntry = async (zip: string) => {
  if (!(await Bun.file(zip).exists())) {
    throw new Error(`${zip} not found (run: bun scripts/teryt-download.ts)`);
  }
  await run(["unzip", "-tq", zip]);
  const entry = (await run(["unzip", "-Z1", zip]))
    .split("\n")
    .find((name) => name.endsWith(".csv"));
  if (!entry) throw new Error(`${zip} holds no CSV file`);
  return entry;
};

const blank = (line: string) => line === "" || line === "\r";

// Every full file ends with a blank line (CRLF CRLF), which COPY reads as a row with missing columns.
// Drops blank lines from a stream of text; the other lines keep their line ends.
export const dropBlankLines = () => {
  let rest = "";
  return new TransformStream<string, string>({
    transform(chunk, controller) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop()!;
      const kept = lines.filter((line) => !blank(line));
      if (kept.length) controller.enqueue(`${kept.join("\n")}\n`);
    },
    flush(controller) {
      if (!blank(rest)) controller.enqueue(rest);
    },
  });
};

// Loads one table and returns its row count and the date of its data.
const load = async (options: Options, target: Target, dataset: Dataset) => {
  const zip = `${options.dir}/${dataset.file}`;
  const entry = await csvEntry(zip);
  await dropIndexes(target, dataset.table);
  const unzip = Bun.spawn(["unzip", "-p", zip, entry], { stdout: "pipe", stderr: "pipe" });
  const data = unzip.stdout
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(dropBlankLines())
    .pipeThrough(new TextEncoderStream());
  await run(psqlCommand(target, options.user, options.db, ["-c", loadSql(dataset)]), data);
  if ((await unzip.exited) !== 0) throw new Error(`${zip}: unzip failed while streaming ${entry}`);
  const [rows, date] = (
    await query(
      target,
      options.user,
      options.db,
      `SELECT count(*), max(stan_na) FROM teryt.${dataset.table}`,
    )
  ).split("|");
  return { rows: Number(rows), date };
};

const command = defineCommand({
  meta: {
    name: "teryt-load",
    description: "Load the TERYT full files (CSV in ZIPs from teryt-download) into Postgres",
  },
  args: argsDef,
  async run({ args, rawArgs }) {
    const options = rejectInput(() => {
      rejectUnknownFlags(rawArgs, [
        ...Object.keys(argsDef).map((name) => `--${name}`),
        "--no-data",
        "--no-indexes",
      ]);
      return toOptions(args);
    });
    const target = targetOf(options);
    const list = new Listr(
      [
        {
          title: "database",
          task: (_ctx, task) =>
            ensureDatabase(target, (message) => {
              task.output = message;
            }),
        },
        {
          title: "schema",
          task: (_ctx, task) =>
            ensureSchema(target, (message) => {
              task.output = message;
            }),
        },
        {
          title: "read access",
          task: (_ctx, task) =>
            ensureAccess(target, (message) => {
              task.output = message;
            }),
        },
        ...(options.data
          ? options.only.map((dataset) => ({
              title: dataset.table,
              task: async (_ctx: unknown, task: { title: string }) => {
                const { rows, date } = await load(options, target, dataset);
                task.title = `${dataset.table}: ${rows.toLocaleString("en")} rows (data of ${date})`;
              },
            }))
          : []),
        ...(options.indexes
          ? [
              {
                title: "indexes",
                task: (_ctx: unknown, task: { output: string }) =>
                  ensureIndexes(target, (message) => {
                    task.output = message;
                  }),
              },
            ]
          : []),
      ],
      { rendererOptions: { collapseErrors: false } },
    );
    try {
      await list.run();
      console.log(
        "Source: Główny Urząd Statystyczny, TERYT (https://eteryt.stat.gov.pl); name the source and the date of the data when you reuse it.",
      );
    } catch {
      // listr2 has shown the failed step and its error.
      process.exitCode = 1;
    }
  },
});

if (import.meta.main) await runMain(command);
