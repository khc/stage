import {
  ariaSort,
  features,
  SortHeader,
  TablePagination,
  tableCard,
  type DataTableFeatures,
} from "@stage/ui/blocks/data-table";
import { SearchInput } from "@stage/ui/blocks/search-input";
import { Empty, ErrorBox, IdBadge, Loading } from "@stage/ui/blocks/states";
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
import { Spinner } from "@stage/ui/components/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@stage/ui/components/table";
import { Link } from "@tanstack/react-router";
import { createColumnHelper, useTable, type ExpandedState } from "@tanstack/react-table";
import {
  Box,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Layers3,
  Play,
  Plus,
  RefreshCw,
  Search,
  Workflow,
} from "lucide-react";
import { useMemo, useState } from "react";

import { agentLabel, jobLabel, shortJobName, taskTitle } from "@/lib/api";
import { useNav } from "@/lib/nav";
import { usePlatformLive } from "@/lib/platform-events";
import { useJobs, useTasks } from "@/lib/queries";

import { sessionHeading, useJobAgents } from "./session-parts";
import { buildTaskForest, rowMatches, type TaskNode } from "./task-tree";
import { useRunTask } from "./use-run-task";

const columnHelper = createColumnHelper<DataTableFeatures, TaskNode>();

const TITLE = "title";
const COLUMN_VISIBILITY: Record<string, string> = {
  job: "hidden md:table-cell",
  agent: "hidden lg:table-cell",
  sessions: "hidden md:table-cell",
};
// A sub-task is indented a step per level, up to this many levels.
const MAX_INDENT = 8;

function RunButton({ task }: { task: TaskNode }) {
  const runTask = useRunTask();
  return (
    <span title={task.jobName ? undefined : "Assign a job to run this task"}>
      <Button
        variant="outline"
        size="sm"
        disabled={!task.jobName || runTask.isPending}
        onClick={(e) => {
          e.stopPropagation();
          runTask.mutate({ taskId: task.taskId });
        }}
        aria-label={`Run task ${taskTitle(task)}${task.jobName ? "" : " (needs a job)"}`}
      >
        {runTask.isPending ? <Spinner /> : <Play />}
        Run
      </Button>
    </span>
  );
}

function TaskJobBadge({ jobName }: { jobName?: string }) {
  const jobsQuery = useJobs();
  const job = jobName
    ? jobsQuery.data?.jobs.find((candidate) => shortJobName(candidate) === jobName)
    : undefined;
  return (
    <IdBadge
      variant={jobName ? "warm" : "destructive"}
      icon={<Box />}
      label={job ? jobLabel(job) : (jobName ?? "Needs job")}
      systemId={jobName}
    />
  );
}

function TaskAgentBadge({ jobName, agentName }: { jobName?: string; agentName?: string }) {
  const agents = useJobAgents(agentName ? jobName : undefined);
  const agent = agentName
    ? agents.data?.agents.find((candidate) => candidate.name === agentName)
    : undefined;
  return (
    <IdBadge
      variant={agentName ? "secondary" : "outline"}
      icon={<Workflow />}
      label={agent ? agentLabel(agent) : (agentName ?? "Default")}
      systemId={agentName}
      title={agent?.description}
    />
  );
}

function TaskName({
  task,
  depth,
  canExpand,
  open,
  hasTree,
  onToggle,
}: {
  task: TaskNode;
  depth: number;
  canExpand: boolean;
  open: boolean;
  hasTree: boolean;
  onToggle: () => void;
}) {
  const { openTask } = useNav();
  const promptPreview =
    task.name?.trim() && task.prompt.trim() !== "{}"
      ? (sessionHeading(task.prompt) ?? task.prompt)
      : undefined;
  return (
    <div
      className="flex min-w-0 items-center gap-1"
      style={{ paddingLeft: Math.min(depth, MAX_INDENT) * 20 }}
    >
      {hasTree &&
        (canExpand ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-6 shrink-0 max-md:size-8"
            aria-expanded={open}
            aria-label={open ? "Hide sub-tasks" : "Show sub-tasks"}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            {open ? <ChevronDown /> : <ChevronRight />}
          </Button>
        ) : (
          <span className="size-6 shrink-0 max-md:size-8" />
        ))}
      <Item size="xs" className="min-w-0 flex-1 p-0">
        <ItemMedia variant="icon" className="rounded-lg bg-primary/10 p-2 text-primary">
          {depth > 0 ? <CornerDownRight /> : <Layers3 />}
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle>
            {/* The row click is a mouse shortcut; this button is the keyboard stop. */}
            <button
              type="button"
              className="truncate hover:underline"
              onClick={(e) => {
                e.stopPropagation();
                void openTask(task.taskId);
              }}
            >
              {taskTitle(task)}
            </button>
          </ItemTitle>
          {promptPreview && (
            <ItemDescription className="hidden truncate text-xs md:block">
              {promptPreview}
            </ItemDescription>
          )}
          <ItemDescription
            className={
              task.agentName
                ? "block truncate text-xs lg:hidden"
                : "block truncate text-xs md:hidden"
            }
          >
            <span className="md:hidden">{task.jobName ?? "Needs job"}</span>
            {task.agentName ? (
              <>
                <span className="md:hidden"> · </span>
                {task.agentName}
              </>
            ) : null}
          </ItemDescription>
        </ItemContent>
      </Item>
    </div>
  );
}

const columns = columnHelper.columns([
  columnHelper.accessor((task) => taskTitle(task), {
    id: TITLE,
    header: ({ column }) => <SortHeader column={column} title="Task" />,
    sortFn: "text",
    cell: ({ row, table }) => {
      // A search opens every sub-task it found, so the toggle does nothing while it is active.
      const searching = !!table.options.state?.globalFilter;
      return (
        <TaskName
          task={row.original}
          depth={row.depth}
          canExpand={row.getCanExpand() && !searching}
          open={row.getIsExpanded()}
          hasTree={table.getCanSomeRowsExpand()}
          onToggle={row.getToggleExpandedHandler()}
        />
      );
    },
  }),
  columnHelper.accessor((task) => task.sessionCount ?? 0, {
    id: "sessions",
    header: ({ column }) => <SortHeader column={column} title="Sessions" />,
    sortFn: "alphanumeric",
    cell: ({ row }) => (
      <span className="text-sm text-muted-foreground tabular-nums">
        {row.original.sessionCount ?? "–"}
      </span>
    ),
  }),
  columnHelper.accessor((task) => task.jobName ?? "", {
    id: "job",
    header: ({ column }) => <SortHeader column={column} title="Job" />,
    sortFn: "text",
    cell: ({ row }) => <TaskJobBadge jobName={row.original.jobName} />,
  }),
  columnHelper.accessor((task) => task.agentName ?? "", {
    id: "agent",
    header: ({ column }) => <SortHeader column={column} title="Agent" />,
    sortFn: "text",
    cell: ({ row }) => (
      <TaskAgentBadge jobName={row.original.jobName} agentName={row.original.agentName} />
    ),
  }),
  columnHelper.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => (
      <div className="flex justify-end">
        <RunButton task={row.original} />
      </div>
    ),
  }),
]);

// `limit` caps the rows shown (the overview) and links to the full list; without it the table pages.
export function TasksPanel({ title, limit }: { title: string; limit?: number }) {
  const tasksQuery = useTasks();
  const { openTask, openCreate } = useNav();
  const live = usePlatformLive();
  const [search, setSearch] = useState("");
  // Sub-tasks sit under the task that caused them and start collapsed.
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const tasks = tasksQuery.data?.tasks;
  const forest = useMemo(() => buildTaskForest(tasks ?? []), [tasks]);
  const table = useTable({
    features,
    data: forest,
    columns,
    getRowId: (task) => task.taskId,
    getSubRows: (task) => task.subTasks,
    filterFromLeafRows: true,
    globalFilterFn: (row, _columnId, query: string) => rowMatches(row, query),
    getColumnCanGlobalFilter: (column) => column.id === TITLE,
    // A search opens every sub-task it found.
    state: { globalFilter: search, expanded: search ? true : expanded },
    onExpandedChange: setExpanded,
    initialState: { pagination: { pageIndex: 0, pageSize: limit ?? 10 } },
    paginateExpandedRows: false,
    // The overview shows one page; a search shows every match instead of hiding the rest.
    manualPagination: !!limit && !!search,
  });
  const rows = table.getRowModel().rows;
  const total = tasks?.length ?? 0;
  return (
    <div>
      <Card className={tableCard}>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 pb-4">
          <CardTitle className="flex items-center gap-2">
            <Layers3 className="size-4" />
            {title}
            {tasksQuery.data && <Badge variant="secondary">{total}</Badge>}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput label="Search tasks" value={search} onChange={setSearch} />
            <Button onClick={() => void openCreate()}>
              <Plus />
              New task
            </Button>
          </div>
        </CardHeader>
        <CardContent className="px-0">
          {tasksQuery.isPending ? (
            <Loading label="Loading tasks…" />
          ) : tasksQuery.isError ? (
            <div className="px-4">
              <ErrorBox error={tasksQuery.error} retry={() => void tasksQuery.refetch()} />
            </div>
          ) : !total ? (
            <Empty
              icon={<Layers3 />}
              title="Your next idea starts here"
              action={
                <Button size="sm" onClick={() => void openCreate()}>
                  <Plus />
                  Create a task
                </Button>
              }
            >
              Save a prompt and choose a job to get started.
            </Empty>
          ) : !rows.length ? (
            <Empty icon={<Search />} title="No matching tasks">
              Try another prompt, job name, or task ID.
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
                          COLUMN_VISIBILITY[header.column.id] ??
                          (header.column.id === TITLE ? "pl-4" : "pr-4")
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
                  <TableRow
                    key={row.id}
                    className="cursor-pointer"
                    onClick={() => void openTask(row.original.taskId)}
                  >
                    {row.getAllCells().map((cell) => (
                      <TableCell
                        key={cell.id}
                        className={
                          COLUMN_VISIBILITY[cell.column.id] ??
                          (cell.column.id === TITLE ? "max-w-xs pl-4" : "pr-4")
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
        <span className="flex items-center gap-2">
          {tasksQuery.data
            ? search
              ? `${rows.length} matching`
              : `${rows.length} of ${total} tasks shown`
            : "Task workspace"}
          {limit && !search && table.getPageCount() > 1 && (
            <Link to="/tasks" className="text-primary hover:underline">
              View all
            </Link>
          )}
        </span>
        {!limit && <TablePagination table={table} />}
        <span className="flex items-center gap-1">
          <RefreshCw className="size-3" />
          {live ? "Live updates" : "Refreshes every 15 seconds"}
        </span>
      </LayerFooter>
    </div>
  );
}
