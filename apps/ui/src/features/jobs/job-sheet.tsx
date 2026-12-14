import {
  CheckCircle2,
  CircleAlert,
  Database,
  Layers3,
  MapPin,
  Plus,
  Server,
  Workflow,
} from "lucide-react";

import {
  PaneHeader,
  PaneSectionHeader,
  PaneTab,
  PaneTabsList,
  TabCount,
  paneBody,
} from "@stage/ui/blocks/pane";
import { ResizableSheetContent } from "@stage/ui/blocks/resizable-sheet";
import { Empty, ErrorBox, IdBadge, Loading } from "@stage/ui/blocks/states";
import { Badge } from "@stage/ui/components/badge";
import { Button } from "@stage/ui/components/button";
import { Sheet } from "@stage/ui/components/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@stage/ui/components/table";
import { Tabs, TabsContent } from "@stage/ui/components/tabs";
import {
  agentLabel,
  jobDetails,
  jobEnvNames,
  jobLabel,
  shortJobName,
  taskTitle,
  type Job,
  type Task,
} from "@/lib/api";
import { useNav } from "@/lib/nav";

import { sessionHeading } from "../tasks/session-parts";
import {
  AgentContract,
  RegisterAgentsButton,
  RegisterAgentsNote,
  useAgentRegistration,
} from "./agents";
import { jobLocation } from "./jobs-table";

export function JobSheet({ job, tasks }: { job?: Job; tasks: Task[] }) {
  const { closeJob, openCreate, openTask } = useNav();
  return (
    <Sheet open={!!job} onOpenChange={(open) => !open && void closeJob()}>
      <ResizableSheetContent
        label="job details"
        className="gap-0 data-[side=right]:md:w-(--sheet-width,36rem)"
      >
        {job && (
          <JobDetails
            job={job}
            tasks={tasks}
            onCreate={() => void openCreate(shortJobName(job))}
            onOpenTask={(id) => void openTask(id)}
          />
        )}
      </ResizableSheetContent>
    </Sheet>
  );
}

function JobDetails({
  job,
  tasks,
  onCreate,
  onOpenTask,
}: {
  job: Job;
  tasks: Task[];
  onCreate: () => void;
  onOpenTask: (taskId: string) => void;
}) {
  const name = shortJobName(job);
  const { agents, query, register } = useAgentRegistration(name, !!job.name);
  const jobTasks = tasks.filter((task) => task.jobName === name);
  const envNames = jobEnvNames(job);
  const status = jobDetails(job).find(([label]) => label === "Status")?.[1];
  return (
    <>
      <PaneHeader
        icon={<Server />}
        title={jobLabel(job)}
        id={job.name ?? "Resource name unavailable"}
      >
        <Badge variant="outline" className="font-mono">
          <MapPin />
          {jobLocation(job) ?? "Cloud Run"}
        </Badge>
        {status && (
          <Badge variant={status === "Ready" ? "success" : "destructive"}>
            {status === "Ready" ? <CheckCircle2 aria-hidden /> : <CircleAlert aria-hidden />}
            {status}
          </Badge>
        )}
        <span className="ml-auto flex items-center gap-2">
          <RegisterAgentsButton register={register} disabled={!job.name} />
          <Button onClick={onCreate}>
            <Plus />
            Create task
          </Button>
        </span>
        <div className="basis-full empty:hidden">
          <RegisterAgentsNote register={register} />
        </div>
      </PaneHeader>
      <Tabs defaultValue="overview" className="min-h-0 flex-1 gap-0">
        <PaneTabsList>
          <PaneTab value="overview">
            <Database />
            Overview
          </PaneTab>
          <PaneTab value="agents">
            <Workflow />
            Agents <TabCount>{agents.length}</TabCount>
          </PaneTab>
          <PaneTab value="tasks">
            <Layers3 />
            Tasks <TabCount>{jobTasks.length}</TabCount>
          </PaneTab>
        </PaneTabsList>
        <TabsContent value="overview" className={paneBody}>
          <PaneSectionHeader
            title="Job details"
            description="Cloud Run configuration for this worker."
          />
          <div className="shrink-0 overflow-hidden rounded-lg border">
            <Table className="table-fixed">
              <TableBody>
                {jobDetails(job).map(([label, value]) => (
                  <TableRow key={label}>
                    <TableCell className="w-[40%] text-muted-foreground">{label}</TableCell>
                    <TableCell className="break-all whitespace-normal">{value}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaneSectionHeader
            title="Environment variables"
            description="Variable names configured on this container; values are never exposed."
          />
          {envNames.length ? (
            <EnvTable names={envNames} />
          ) : (
            <small className="text-muted-foreground">None set.</small>
          )}
        </TabsContent>
        <TabsContent value="agents" className={paneBody}>
          <PaneSectionHeader
            title="Registered agents"
            description="The agents inside this job's container."
          />
          {query.isError ? (
            <ErrorBox error={query.error} retry={() => void query.refetch()} />
          ) : query.isPending ? (
            <Loading label="Loading agents…" />
          ) : !agents.length ? (
            <Empty icon={<Workflow />} title="No agents registered">
              Register this job to record the agents in its container.
            </Empty>
          ) : (
            agents.map((agent) => (
              <article key={agent.name} className="flex flex-col gap-2 rounded-lg border p-3">
                <h3 className="flex items-center gap-1.5 font-medium">
                  <Workflow className="size-3.5" />
                  {agentLabel(agent)}
                  {agentLabel(agent) !== agent.name && (
                    <code className="text-xs font-normal text-muted-foreground">{agent.name}</code>
                  )}
                </h3>
                {agent.description && (
                  <p className="text-sm text-muted-foreground">{agent.description}</p>
                )}
                <AgentContract agent={agent} />
              </article>
            ))
          )}
        </TabsContent>
        <TabsContent value="tasks" className={paneBody}>
          <PaneSectionHeader title="Tasks" description="Saved tasks assigned to this job." />
          {!jobTasks.length ? (
            <Empty icon={<Layers3 />} title="No tasks yet">
              Create a task for this job to see it here.
            </Empty>
          ) : (
            jobTasks.map((task) => {
              const agent = task.agentName
                ? agents.find((candidate) => candidate.name === task.agentName)
                : undefined;
              const promptPreview =
                task.name?.trim() && task.prompt.trim() !== "{}"
                  ? (sessionHeading(task.prompt) ?? task.prompt)
                  : undefined;
              return (
                <article
                  key={task.taskId}
                  className="relative flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors hover:bg-muted/40"
                >
                  <button
                    type="button"
                    className="truncate text-left text-sm font-medium after:absolute after:inset-0 hover:underline"
                    onClick={() => onOpenTask(task.taskId)}
                  >
                    {taskTitle(task)}
                  </button>
                  {promptPreview && (
                    <span className="truncate text-xs text-muted-foreground">{promptPreview}</span>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <IdBadge
                      variant={task.agentName ? "secondary" : "outline"}
                      className="relative z-10"
                      icon={<Workflow />}
                      label={agent ? agentLabel(agent) : (task.agentName ?? "Default agent")}
                      systemId={task.agentName ?? undefined}
                    />
                    <code className="font-mono">…{task.taskId.slice(-6)}</code>
                  </div>
                </article>
              );
            })
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}

// Only the names: the service never sends the values.
function EnvTable({ names }: { names: string[] }) {
  return (
    <div className="shrink-0 overflow-hidden rounded-lg border">
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {names.map((name) => (
            <TableRow key={name}>
              <TableCell className="font-mono text-xs">{name}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
