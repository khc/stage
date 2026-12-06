import type { LogicalReference } from "./postgres-connector";

// Logical joins for data/schemas/teryt.sql, which declares primary keys without foreign keys. A
// LogicalReference holds one column pair, so the composite join of a locality to its municipality,
// (woj, pow, gmi, rodz_gmi) = (woj, pow, gmi, rodz), is four references that carry the same note.
const composite = "Composite join: (woj, pow, gmi, rodz_gmi) = (woj, pow, gmi, rodz)";

export const terytLogicalReferences: LogicalReference[] = [
  {
    schema: "teryt",
    fromTable: "simc",
    fromColumn: "rm",
    toTable: "wmrodz",
    toColumn: "rm",
    note: "Type of the locality",
  },
  {
    schema: "teryt",
    fromTable: "simc",
    fromColumn: "sympod",
    toTable: "simc",
    toColumn: "sym",
    note: "The locality a part belongs to (equal to sym for a locality)",
  },
  {
    schema: "teryt",
    fromTable: "ulic",
    fromColumn: "sym",
    toTable: "simc",
    toColumn: "sym",
    note: "The locality a street is in",
  },
  {
    schema: "teryt",
    fromTable: "simc",
    fromColumn: "woj",
    toTable: "terc",
    toColumn: "woj",
    note: composite,
  },
  {
    schema: "teryt",
    fromTable: "simc",
    fromColumn: "pow",
    toTable: "terc",
    toColumn: "pow",
    note: composite,
  },
  {
    schema: "teryt",
    fromTable: "simc",
    fromColumn: "gmi",
    toTable: "terc",
    toColumn: "gmi",
    note: composite,
  },
  {
    schema: "teryt",
    fromTable: "simc",
    fromColumn: "rodz_gmi",
    toTable: "terc",
    toColumn: "rodz",
    note: composite,
  },
];
