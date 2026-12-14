import { Badge } from "@stage/ui/components/badge";
import { Checkbox } from "@stage/ui/components/checkbox";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@stage/ui/components/table";

import preview from "../.storybook/preview";

const runs = [
  { task: "Nightly report", job: "reporter", status: "Succeeded", duration: "2m 14s" },
  { task: "Dependency audit", job: "auditor", status: "Running", duration: "47s" },
  { task: "Release notes", job: "writer", status: "Failed", duration: "1m 02s" },
  { task: "Docs sync", job: "writer", status: "Succeeded", duration: "3m 38s" },
];

const tone = { Succeeded: "secondary", Running: "outline", Failed: "destructive" } as const;

const meta = preview.meta({
  title: "Components/Table",
  component: Table,
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "A responsive table. Compose it from `TableHeader`, `TableBody`, `TableFooter`, `TableRow`, `TableHead`, `TableCell`, and `TableCaption`. For sortable tables, see the `data-table` block.",
      },
    },
  },
});

export const Default = meta.story({
  render: (args) => (
    <Table {...args}>
      <TableCaption>Recent task runs.</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Task</TableHead>
          <TableHead>Job</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Duration</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {runs.map(({ task, job, status, duration }) => (
          <TableRow key={task}>
            <TableCell className="font-medium">{task}</TableCell>
            <TableCell>{job}</TableCell>
            <TableCell>
              <Badge variant={tone[status as keyof typeof tone]}>{status}</Badge>
            </TableCell>
            <TableCell className="text-right">{duration}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ),
});

export const Footer = meta.story({
  parameters: {
    docs: { description: { story: "`TableFooter` holds totals or a summary row." } },
  },
  render: (args) => (
    <Table {...args}>
      <TableHeader>
        <TableRow>
          <TableHead>Job</TableHead>
          <TableHead className="text-right">Runs</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>reporter</TableCell>
          <TableCell className="text-right">24</TableCell>
        </TableRow>
        <TableRow>
          <TableCell>writer</TableCell>
          <TableCell className="text-right">11</TableCell>
        </TableRow>
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="text-right">35</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  ),
});

export const Selection = meta.story({
  parameters: {
    docs: {
      description: {
        story:
          'Mark a row with `data-state="selected"`. A cell that holds a checkbox drops its right padding.',
      },
    },
  },
  render: (args) => (
    <Table {...args}>
      <TableHeader>
        <TableRow>
          <TableHead className="w-8">
            <Checkbox aria-label="Select all" />
          </TableHead>
          <TableHead>Task</TableHead>
          <TableHead>Job</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {runs.slice(0, 3).map(({ task, job }, index) => (
          <TableRow key={task} data-state={index === 1 ? "selected" : undefined}>
            <TableCell>
              <Checkbox aria-label={`Select ${task}`} defaultChecked={index === 1} />
            </TableCell>
            <TableCell className="font-medium">{task}</TableCell>
            <TableCell>{job}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ),
});
