import { LayerFooter, layerCard, surface } from "@stage/ui/blocks/surface";
import { Button } from "@stage/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@stage/ui/components/card";
import type { ReactNode } from "react";

import preview from "../.storybook/preview";

// The surface blocks, as the app's cards use them: the Card's fill, edge and shadow, and the layer under a list card.
function Backdrop({ children }: { children: ReactNode }) {
  return <div className="aurora w-[28rem] max-w-full p-6">{children}</div>;
}

const meta = preview.meta({
  title: "Blocks/Surface",
  component: Card,
  tags: ["!autodocs"],
  decorators: [(Story) => <Backdrop>{<Story />}</Backdrop>],
  parameters: {
    layout: "centered",
    docs: {
      description: {
        component:
          "`surface` is the fill, edge and shadow the sidebar, the prompt input and the cards share. `layerCard` is a `Card` that sits on a `LayerFooter`: the footer is tucked under the card's bottom edge, so the card's shadow falls on it.",
      },
    },
  },
});

export const Default = meta.story({
  render: () => (
    <Card className={surface}>
      <CardHeader>
        <CardTitle>Saved tasks</CardTitle>
        <CardDescription>Prompts ready for your next run.</CardDescription>
      </CardHeader>
      <CardContent>Nightly report, Dependency audit, Release notes</CardContent>
    </Card>
  ),
});

export const LayerCard = meta.story({
  render: () => (
    <div>
      <Card className={layerCard}>
        <CardHeader>
          <CardTitle>Jobs</CardTitle>
          <CardDescription>The workers behind your tasks.</CardDescription>
        </CardHeader>
        <CardContent className="pb-(--card-spacing)">5 Cloud Run jobs in us-central1.</CardContent>
      </Card>
      <LayerFooter>
        <span>5 of 5 jobs shown</span>
        <Button variant="ghost" size="sm">
          Refresh
        </Button>
      </LayerFooter>
    </div>
  ),
});
