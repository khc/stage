import { Card, CardIcon } from "@stage/ui/blocks/card";
import { LayerFooter } from "@stage/ui/blocks/surface";
import { Button } from "@stage/ui/components/button";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@stage/ui/components/card";
import { Activity, ChevronRight, Layers3 } from "lucide-react";

import preview from "../.storybook/preview";

const primary = "bg-linear-to-br from-brand-1/20 to-brand-3/20 text-primary";

const meta = preview.meta({
  title: "Blocks/Card",
  component: Card,
  argTypes: {
    interactive: {
      control: "boolean",
      description: "The card is a link: it gets a hover fill.",
      table: { type: { summary: "boolean" }, defaultValue: { summary: "false" } },
    },
    layered: {
      control: "boolean",
      description: "Sit the card on a `LayerFooter` placed right after it.",
      table: { type: { summary: "boolean" }, defaultValue: { summary: "false" } },
    },
    size: {
      control: "inline-radio",
      options: ["default", "sm"],
      description: "The primitive's size: tighter spacing for `sm`.",
      table: { type: { summary: '"default" | "sm"' }, defaultValue: { summary: "default" } },
    },
    className: {
      control: "text",
      description: "Extra classes, merged after the surface classes.",
      table: { type: { summary: "string" } },
    },
  },
  args: { interactive: false, layered: false },
  decorators: [
    (Story) => (
      <div className="w-[32rem] max-w-full p-6">
        <Story />
      </div>
    ),
  ],
  parameters: {
    layout: "centered",
    docs: {
      description: {
        component:
          "A `Card` on the app's surface (`surface`), composed from the same parts as the primitive. `CardIcon` is the tinted tile in the corner. Set `interactive` when the card is a link, and `layered` to sit it on a `LayerFooter`.",
      },
    },
  },
});

export const Default = meta.story({
  args: { interactive: true },
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardIcon tone={primary}>
          <Layers3 />
        </CardIcon>
        <CardDescription>Saved tasks</CardDescription>
        <CardTitle className="text-3xl">9</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
        <span>Ready for your next execution</span>
        <ChevronRight className="size-4" aria-hidden />
      </CardContent>
    </Card>
  ),
});

export const Static = meta.story({
  render: (args) => (
    <Card {...args}>
      <CardHeader>
        <CardIcon tone="bg-success/10 text-success">
          <Activity />
        </CardIcon>
        <CardDescription>API connection</CardDescription>
        <CardTitle className="text-3xl">Healthy</CardTitle>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">Checked 09:41</CardContent>
    </Card>
  ),
});

export const WithFooter = meta.story({
  args: { layered: true },
  parameters: {
    docs: {
      description: {
        story:
          "`layered` plus a `LayerFooter` right after the card: the card's shadow falls on the footer, as under the list cards.",
      },
    },
  },
  render: (args) => (
    <>
      <Card {...args}>
        <CardHeader>
          <CardIcon tone={primary}>
            <Layers3 />
          </CardIcon>
          <CardDescription>Saved tasks</CardDescription>
          <CardTitle className="text-3xl">9</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          Ready for your next execution
        </CardContent>
      </Card>
      <LayerFooter>
        <span>3 running now</span>
        <Button variant="ghost" size="sm">
          View all
        </Button>
      </LayerFooter>
    </>
  ),
});
