import { createComponentImplementation, type ReactComponentImplementation } from "@a2ui/react";
import type { ComponentApi } from "@a2ui/web_core/v1_0";
import { DynamicStringSchema, DynamicValueSchema, WeightSchema, spec } from "@a2ui/web_core/v1_0";
import {
  ariaSort,
  features,
  SortHeader,
  type DataTableFeatures,
} from "@stage/ui/blocks/data-table";
import { Button } from "@stage/ui/components/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@stage/ui/components/table";
import {
  createColumnHelper,
  useTable,
  type PaginationState,
  type SortingState,
} from "@tanstack/react-table";
import { useMemo } from "react";
import { z } from "zod/v3";

import { weightStyle } from "./a2ui-shadcn";

// A component of Stage's own, not of the Basic catalog: a header of column names and rows of plain cells,
// drawn like shadcn's Data Table (TanStack Table with the shared `features`, the shadcn Table in a bordered
// frame, SortHeader, and a footer with the row count and Previous and Next, ten rows to a page).
// `rows` is a list of objects read by the column keys, or a binding to one in the data model.
// The library's zod 3 models, seen through this app's zod: a union of two copies of the types is too deep for
// the compiler, and a schema is read at run time by shape alone.
const dynamicString = DynamicStringSchema as unknown as z.ZodTypeAny;
const dynamicValue = DynamicValueSchema as unknown as z.ZodTypeAny;
const weight = WeightSchema as unknown as z.ZodTypeAny;
const annotate = spec as unknown as <T extends z.ZodTypeAny>(schema: T, annotation: object) => T;

export const TableApi = {
  name: "Table",
  schema: annotate(
    z
      .object({
        label: dynamicString
          .describe("REF:#/$defs/DynamicString|The name of the table.")
          .optional(),
        columns: z
          .array(
            annotate(
              z.object({
                key: z.string().describe("The field of each row this column shows."),
                title: dynamicString.describe("REF:#/$defs/DynamicString|The column name."),
                sortable: z
                  .boolean()
                  .describe("If true, pressing the column name sorts the rows by it.")
                  .optional(),
              }),
              { closure: "additionalProperties" },
            ),
          )
          .min(1)
          .describe("The columns, left to right."),
        rows: dynamicValue.describe(
          "REF:#/$defs/DynamicValue|A list of objects keyed by the column keys, or a binding to one.",
        ),
        weight: weight.optional(),
      })
      .describe("A table of rows under a header of column names; sortable columns sort the rows.")
      .strict(),
    { mixins: [] },
  ),
};

type Cell = string | number | boolean | null | undefined;
type Row = Record<string, Cell>;
type ColumnSpec = { key: string; title: string; sortable?: boolean };

const isRecord = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// What the table shows is a list of objects; anything else the data model holds is no rows.
export const toRows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

// A missing or empty cell is `undefined`, which sorts last whichever way the column sorts.
const cellOf = (row: Row, key: string): Cell => {
  const cell = Object.hasOwn(row, key) ? row[key] : undefined;
  return cell === null || cell === "" ? undefined : cell;
};

const columnHelper = createColumnHelper<DataTableFeatures, Row>();

export const toColumns = (specs: ColumnSpec[]) =>
  columnHelper.columns(
    specs.map(({ key, title, sortable }) =>
      columnHelper.accessor((row) => cellOf(row, key), {
        id: key,
        header: sortable ? ({ column }) => <SortHeader column={column} title={title} /> : title,
        enableSorting: sortable === true,
        sortFn: "alphanumeric",
        sortUndefined: "last",
        sortDescFirst: false,
        cell: ({ getValue }) => {
          const value = getValue();
          return typeof value === "number" ? (
            <span className="tabular-nums">{value}</span>
          ) : (
            String(value ?? "")
          );
        },
      }),
    ),
  );

// What the binder gives the part: the properties with every binding resolved.
export type TableProps = {
  label?: string;
  columns?: ColumnSpec[];
  rows?: unknown;
  weight?: number;
};

// Where the table starts: a test draws it already sorted or on a later page, which a click would do.
export type TableInitialState = { sorting?: SortingState; pagination?: PaginationState };

export function SurfaceTable({
  initialState,
  ...props
}: TableProps & { initialState?: TableInitialState }) {
  const columns = useMemo(() => toColumns(props.columns ?? []), [props.columns]);
  const data = useMemo(() => toRows(props.rows), [props.rows]);
  const table = useTable({ features, data, columns, initialState });
  const rows = table.getRowModel().rows;
  return (
    <div style={weightStyle(props.weight)}>
      <div className="overflow-hidden rounded-md border">
        <Table>
          {props.label ? <TableCaption className="sr-only">{props.label}</TableCaption> : null}
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id} aria-sort={ariaSort(header.column.getIsSorted())}>
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  No results.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-end gap-2 py-3">
        <div className="flex-1 text-sm text-muted-foreground">{data.length} row(s)</div>
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11"
          disabled={!table.getCanPreviousPage()}
          onClick={() => table.previousPage()}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11"
          disabled={!table.getCanNextPage()}
          onClick={() => table.nextPage()}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

const TableView = createComponentImplementation(TableApi as unknown as ComponentApi, (render) => (
  <SurfaceTable {...(render.props as TableProps)} />
));

export const tableComponent: ReactComponentImplementation = TableView;
