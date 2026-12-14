import {
  ariaSort,
  features,
  SortHeader,
  TablePagination,
  tableCard,
  type DataTableFeatures,
} from "@stage/ui/blocks/data-table";
import { SearchInput } from "@stage/ui/blocks/search-input";
import { CopyButton, Empty, IdBadge } from "@stage/ui/blocks/states";
import { LayerFooter } from "@stage/ui/blocks/surface";
import { Badge } from "@stage/ui/components/badge";
import { Button } from "@stage/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@stage/ui/components/card";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@stage/ui/components/item";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@stage/ui/components/table";
import { createColumnHelper, useTable } from "@tanstack/react-table";
import { MapPin, Plus, RefreshCw, Search, Server, Workflow } from "lucide-react";
import { useState } from "react";

import preview from "../.storybook/preview";

type Agent = { name: string; label: string };
type JobRow = {
  name: string;
  label: string;
  resource: string;
  location: string;
  tasks: number;
  agents: Agent[];
};

const agents = (...labels: string[]): Agent[] =>
  labels.map((label) => ({ label, name: label.toLowerCase().replaceAll(" ", "_") }));

const job = (name: string, label: string, tasks: number, labels: string[]): JobRow => ({
  name,
  label,
  resource: `projects/floci-local/locations/us-central1/jobs/${name}`,
  location: "us-central1",
  tasks,
  agents: agents(...labels),
});

const jobs: JobRow[] = [
  job("domu", "DOMU", 3, ["Heating curve analyst", "Home assistant"]),
  job("generic", "Generic assistants", 0, ["Assistant", "Document analyser"]),
  job("knowledge", "Knowledge", 5, [
    "Discovery assistant",
    "IMDb assistant",
    "Knowledge assistant",
    "TERYT assistant",
  ]),
  job("orchestrator", "Orchestrator", 1, ["Orchestrator"]),
  job("poets", "Poets", 0, ["Haiku poet", "Limerick poet"]),
];

const moreJobs: JobRow[] = [
  ...jobs,
  job("reporter", "Reporter", 4, ["Nightly reporter"]),
  job("auditor", "Auditor", 2, ["Dependency auditor"]),
  job("writer", "Writer", 7, ["Release notes writer", "Docs writer"]),
  job("triage", "Triage", 0, []),
];

const columnHelper = createColumnHelper<DataTableFeatures, JobRow>();
const NAME = "name";
const MOBILE_HIDDEN = new Set(["location", "tasks", "agents"]);

const columns = columnHelper.columns([
  columnHelper.accessor("label", {
    id: NAME,
    header: ({ column }) => <SortHeader column={column} title="Job" />,
    sortFn: "text",
    cell: ({ row }) => (
      <Item size="xs" className="p-0">
        <ItemMedia variant="icon" className="rounded-lg bg-primary/10 p-2 text-primary">
          <Server />
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle>
            <button type="button" className="truncate hover:underline">
              {row.original.label}
            </button>
          </ItemTitle>
          <ItemDescription className="flex min-w-0 items-center gap-1 text-xs">
            <code className="truncate">{row.original.resource}</code>
            <CopyButton
              value={row.original.resource}
              label="Copy resource name"
              className="-my-1"
            />
          </ItemDescription>
        </ItemContent>
      </Item>
    ),
  }),
  columnHelper.accessor("location", {
    id: "location",
    header: ({ column }) => <SortHeader column={column} title="Region" />,
    sortFn: "text",
    cell: ({ getValue }) => (
      <Badge variant="outline" className="font-mono">
        <MapPin />
        {getValue()}
      </Badge>
    ),
  }),
  columnHelper.accessor("tasks", {
    id: "tasks",
    header: ({ column }) => <SortHeader column={column} title="Tasks" />,
    sortFn: "alphanumeric",
    cell: ({ getValue }) => <span className="tabular-nums">{getValue()}</span>,
  }),
  columnHelper.display({
    id: "agents",
    header: "Agents",
    cell: ({ row }) =>
      row.original.agents.length ? (
        <div className="flex flex-wrap gap-1" aria-label="Registered agents">
          {row.original.agents.map((agent) => (
            <IdBadge
              key={agent.name}
              variant="secondary"
              icon={<Workflow />}
              label={agent.label}
              systemId={agent.name}
            />
          ))}
        </div>
      ) : (
        <small className="text-muted-foreground">No agents registered yet</small>
      ),
  }),
  columnHelper.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: () => (
      <div className="flex items-center justify-end gap-1">
        <Button variant="ghost" size="sm">
          <RefreshCw />
          Register agents
        </Button>
        <Button variant="outline" size="sm">
          <Plus />
          Create task
        </Button>
      </div>
    ),
  }),
]);

const matches = ({ label, name }: JobRow, query: string) => {
  const needle = query.trim().toLowerCase();
  return [label, name].some((text) => text.toLowerCase().includes(needle));
};

// The list page of the app (Jobs): a card with a search and a primary action, a sortable table, and a footer with the count and pages.
function JobsDataTable({
  data,
  pageSize = 10,
  initialSearch = "",
}: {
  data: JobRow[];
  pageSize?: number;
  initialSearch?: string;
}) {
  const [search, setSearch] = useState(initialSearch);
  const table = useTable({
    features,
    data,
    columns,
    getRowId: (row) => row.name,
    globalFilterFn: (row, _columnId, query: string) => matches(row.original, query),
    getColumnCanGlobalFilter: (column) => column.id === NAME,
    state: { globalFilter: search },
    initialState: { pagination: { pageIndex: 0, pageSize } },
  });
  const rows = table.getRowModel().rows;
  return (
    <div className="aurora min-h-svh p-6">
      <Card className={tableCard}>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 pb-4">
          <CardTitle className="flex items-center gap-2">
            <Server className="size-4" />
            Jobs
            <Badge variant="secondary">{data.length}</Badge>
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput label="Search jobs" value={search} onChange={setSearch} />
            <Button>
              <Plus />
              New task
            </Button>
          </div>
        </CardHeader>
        <CardContent className="px-0">
          {!data.length ? (
            <Empty icon={<Server />} title="No jobs configured">
              Create a Cloud Run job in the configured project and region, then refresh this
              workspace.
            </Empty>
          ) : !rows.length ? (
            <Empty icon={<Search />} title="No matching jobs">
              Try another job name.
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((group) => (
                  <TableRow key={group.id}>
                    {group.headers.map((header) => (
                      <TableHead
                        key={header.id}
                        aria-sort={ariaSort(header.column.getIsSorted())}
                        className={
                          MOBILE_HIDDEN.has(header.column.id)
                            ? "hidden md:table-cell"
                            : header.column.id === NAME
                              ? "pl-4"
                              : "pr-4"
                        }
                      >
                        {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} className="cursor-pointer">
                    {row.getAllCells().map((cell) => (
                      <TableCell
                        key={cell.id}
                        className={
                          MOBILE_HIDDEN.has(cell.column.id)
                            ? "hidden md:table-cell"
                            : cell.column.id === NAME
                              ? "max-w-xs pl-4"
                              : "pr-4"
                        }
                      >
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <LayerFooter>
        <span>
          {search ? `${rows.length} matching` : `${rows.length} of ${data.length} jobs shown`}
        </span>
        <TablePagination table={table} />
        <span className="flex items-center gap-1">
          <RefreshCw className="size-3" />
          Refreshes every 15 seconds
        </span>
      </LayerFooter>
    </div>
  );
}

const meta = preview.meta({
  title: "Blocks/DataTable",
  component: JobsDataTable,
  tags: ["!autodocs"],
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The list page the app's Jobs, Tasks and Providers screens share: `tableCard` with a header (title, count, `SearchInput`, primary action), a `Table` with `SortHeader` columns from `@tanstack/react-table`, and a `LayerFooter` with the count and `TablePagination`.",
      },
    },
  },
  args: { data: jobs },
});

export const Jobs = meta.story({});

export const Paginated = meta.story({
  args: { data: moreJobs, pageSize: 4 },
  parameters: {
    docs: { description: { story: "`TablePagination` appears when the rows exceed a page." } },
  },
});

export const NoMatches = meta.story({ args: { initialSearch: "zzz" } });

export const NoJobs = meta.story({ args: { data: [] } });
