import { expect, test } from "bun:test";

import { terytLogicalReferences } from "./teryt-relations";

const schema = await Bun.file(
  new URL("../../../../data/schemas/teryt.sql", import.meta.url),
).text();

// table -> its columns, from the CREATE TABLE blocks of data/schemas/teryt.sql
const columns = new Map(
  [...schema.matchAll(/CREATE TABLE teryt\.(\w+) \(([\s\S]*?)\n\);/g)].map(([, table, body]) => [
    table!,
    new Set(
      [...body!.matchAll(/^ {2}(\w+)\s/gm)]
        .map(([, column]) => column!)
        .filter((c) => c !== "PRIMARY"),
    ),
  ]),
);

test("every logical reference names a table and a column of data/schemas/teryt.sql", () => {
  expect(columns.size).toBe(4);
  expect(terytLogicalReferences.length).toBeGreaterThan(0);
  for (const ref of terytLogicalReferences) {
    expect(ref.schema, JSON.stringify(ref)).toBe("teryt");
    expect(columns.get(ref.fromTable)?.has(ref.fromColumn), JSON.stringify(ref)).toBe(true);
    expect(columns.get(ref.toTable)?.has(ref.toColumn), JSON.stringify(ref)).toBe(true);
  }
});

test("the joins of the instruction are there: locality to type, municipality, parent and street to locality", () => {
  const edges = terytLogicalReferences.map(
    (r) => `${r.fromTable}.${r.fromColumn}->${r.toTable}.${r.toColumn}`,
  );
  expect(edges).toEqual(
    expect.arrayContaining([
      "simc.rm->wmrodz.rm",
      "simc.sympod->simc.sym",
      "ulic.sym->simc.sym",
      "simc.woj->terc.woj",
      "simc.pow->terc.pow",
      "simc.gmi->terc.gmi",
      "simc.rodz_gmi->terc.rodz",
    ]),
  );
});

test("the four columns of the composite join to terc say so", () => {
  const composite = terytLogicalReferences.filter((r) => r.toTable === "terc");
  expect(composite).toHaveLength(4);
  for (const ref of composite) expect(ref.note).toContain("Composite join");
});
