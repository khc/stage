// Downloads the TERYT full files ("pliki pełne", official variants) of the register of the territorial
// division of Poland from the public eTeryt page, as the ZIPs that scripts/teryt-load.ts loads.
// Source: Główny Urząd Statystyczny, https://eteryt.stat.gov.pl (reuse needs the source and the date
// of the data named, and a note when the data was processed).
//
//   bun scripts/teryt-download.ts [--only terc,simc] [--out .cache/teryt] [--url <page>]
//
// The page has no file URLs: each download button is an ASP.NET postback (`__doPostBack`). The script
// GETs the page and POSTs its own form fields back with `__EVENTTARGET` set to the button. No login and
// no cookie is needed (checked on 2026-12-06). The date field `ctl00$body$TBData` defaults to today.
//
// What the page and the files looked like on 2026-12-06 (the form fields and file names can change
// without notice; `datasets` below is the one place to update):
// - Fields posted: `__VIEWSTATE`, `__VIEWSTATEGENERATOR`, `ctl00$body$TBData`, `__EVENTTARGET`
//   (and the empty `__EVENTARGUMENT`, `__LASTFOCUS`). There is no `__EVENTVALIDATION`.
// - Buttons (official variants): ctl00$body$BTERCUrzedowyPobierz, BSIMCUrzedowyPobierz,
//   BULICUrzedowyPobierz and BRodzMiejPobierz (WMRODZ). The address variants end in `AdresowyPobierz`;
//   the statistical SIMC is a "Generuj" step, not a download. NTS has no button.
// - Each ZIP holds an XML and a CSV: TERC_Urzedowy_<date>.csv, SIMC_Urzedowy_<date>.csv,
//   ULIC_Urzedowy_<date>.csv and WMRODZ_<date>.csv (the date is in the name).
// - The CSV files are UTF-8 with a BOM, CRLF line ends, `;` separated, with a header row:
//     TERC    WOJ;POW;GMI;RODZ;NAZWA;NAZWA_DOD;STAN_NA                                (4,360 rows)
//     SIMC    WOJ;POW;GMI;RODZ_GMI;RM;MZ;NAZWA;SYM;SYMPOD;STAN_NA                     (101,865 rows)
//     ULIC    WOJ;POW;GMI;RODZ_GMI;SYM;SYM_UL;CECHA;NAZWA_1;NAZWA_2;STAN_NA           (310,688 rows)
//     WMRODZ  RM;NAZWA_RM;STAN_NA                                                     (12 rows)
//   Every file ends with an extra blank line (CRLF CRLF); the loader drops it.
//   An empty field is null (TERC pow/gmi/rodz, ULIC nazwa_2). Double quotes are part of the data
//   (`Mazewo Dworskie"B"`, `Lewińskiego "Chuchry"`, a field that is `"Grota"`), not CSV quoting.
import { rejectInput, rejectUnknownFlags } from "@stage/scripts/cli";
import { defineCommand, runMain } from "citty";
import { Listr } from "listr2";

export const PAGE_URL =
  "https://eteryt.stat.gov.pl/eTeryt/rejestr_teryt/udostepnianie_danych/baza_teryt/uzytkownicy_indywidualni/pobieranie/pliki_pelne.aspx";

export type Dataset = { name: "terc" | "simc" | "ulic" | "wmrodz"; control: string };

// Smallest first, like the loader's order, so a problem shows up early.
export const datasets: Dataset[] = [
  { name: "wmrodz", control: "ctl00$body$BRodzMiejPobierz" },
  { name: "terc", control: "ctl00$body$BTERCUrzedowyPobierz" },
  { name: "simc", control: "ctl00$body$BSIMCUrzedowyPobierz" },
  { name: "ulic", control: "ctl00$body$BULICUrzedowyPobierz" },
];

const entities: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

const decode = (value: string) => value.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => entities[e]!);

// The hidden and text inputs of the page with their values: what the browser would post back.
export const parseFormFields = (html: string) => {
  const fields: Record<string, string> = {};
  for (const [tag] of html.matchAll(/<input\b[^>]*>/gi)) {
    const attributes = Object.fromEntries(
      [...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(
        ([, name, double, single]) => [name!.toLowerCase(), decode(double ?? single ?? "")],
      ),
    );
    const type = attributes.type?.toLowerCase();
    if (attributes.name && (type === "hidden" || type === "text")) {
      fields[attributes.name] = attributes.value ?? "";
    }
  }
  return fields;
};

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

// Clicks the dataset's download button: GET the page, POST its fields with the button as the target.
export const downloadDataset = async (
  url: string,
  { name, control }: Dataset,
  fetchFn: typeof fetch = fetch,
) => {
  const page = await fetchFn(url);
  if (!page.ok) throw new Error(`${name}: the page is not available (HTTP ${page.status})`);
  const body = new URLSearchParams({
    ...parseFormFields(await page.text()),
    __EVENTTARGET: control,
  });
  const response = await fetchFn(url, { method: "POST", body });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.includes("application/zip") || !isZip(bytes)) {
    throw new Error(
      `${name}: expected a ZIP, got ${type || "no content type"} (HTTP ${response.status})`,
    );
  }
  return bytes;
};

// The datasets named in `--only` (comma separated), or all of them.
export const selectDatasets = (only: string | undefined) =>
  only
    ? only.split(",").map((name) => {
        const dataset = datasets.find((candidate) => candidate.name === name);
        if (!dataset) throw new Error(`Unknown dataset: ${name}`);
        return dataset;
      })
    : datasets;

const command = defineCommand({
  meta: {
    name: "teryt-download",
    description: "Download the TERYT full files (TERC, SIMC, ULIC, WMRODZ) from eTeryt as ZIPs",
  },
  args: {
    only: { type: "string", description: "Comma separated datasets: wmrodz, terc, simc, ulic" },
    out: { type: "string", description: "Directory for the ZIPs", default: ".cache/teryt" },
    url: { type: "string", description: "The eTeryt full-files page", default: PAGE_URL },
  },
  async run({ args, rawArgs }) {
    const selected = rejectInput(() => {
      rejectUnknownFlags(rawArgs, ["--only", "--out", "--url"]);
      return selectDatasets(args.only);
    });
    const list = new Listr<{ failed: number }>(
      selected.map((dataset) => ({
        title: dataset.name,
        task: async (ctx, task) => {
          try {
            const bytes = await downloadDataset(args.url, dataset);
            const path = `${args.out}/${dataset.name}.zip`;
            await Bun.write(path, bytes);
            task.title = `${dataset.name} -> ${path} (${(bytes.length / 1024).toFixed(0)} KB)`;
          } catch (err) {
            ctx.failed++;
            throw err;
          }
        },
      })),
      { concurrent: false, exitOnError: false, rendererOptions: { collapseErrors: false } },
    );
    const { failed } = await list.run({ failed: 0 });
    console.log(`${selected.length - failed} ok, ${failed} failed`);
    process.exitCode = failed ? 1 : 0;
  },
});

if (import.meta.main) await runMain(command);
