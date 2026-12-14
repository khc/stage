import { Overline } from "@stage/ui/blocks/states";
import { Badge } from "@stage/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@stage/ui/components/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@stage/ui/components/collapsible";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";

import { JsonCode } from "@/components/agent-trace";
import { LazyA2uiSurfaces } from "@/features/assistant/assistant-a2ui-lazy";

import { a2uiComponents, compositions, toMessages, type Example } from "./a2ui-components";

const showAction = ({ name, context }: { name: string; context?: Record<string, unknown> }) =>
  toast(`Action: ${name}`, {
    description: context && Object.keys(context).length ? JSON.stringify(context) : undefined,
  });

// One surface as the chat draws it, with the messages an agent would send for it.
function ExampleSurface({ example }: { example: Example }) {
  const messages = toMessages(example);
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption>
        <Overline>{example.title}</Overline>
      </figcaption>
      {/* The chat's surface wrapper keeps a top margin; here the box centres the surface itself. */}
      <div className="grid min-h-20 flex-1 content-center rounded-xl border bg-muted/40 p-4 [&_.a2ui-themed]:mt-0">
        <LazyA2uiSurfaces messages={messages} own={messages} onAction={showAction} />
      </div>
      <Collapsible>
        <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ChevronRight
            aria-hidden
            className="size-3.5 transition-transform group-aria-expanded:rotate-90"
          />
          Messages
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-2">
          <JsonCode value={messages} />
        </CollapsibleContent>
      </Collapsible>
    </figure>
  );
}

function Examples({ examples }: { examples: Example[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-4">
      {examples.map((example) => (
        <ExampleSurface key={example.title} example={example} />
      ))}
    </div>
  );
}

// Every component an agent can show with `render_ui`, drawn by the same renderer and theme as the chat,
// so the components can be tuned in one place. A pressed button shows its action as a toast.
export function ComponentsPage() {
  return (
    <div className="flex flex-col gap-6">
      {a2uiComponents.map((doc) => (
        <Card key={doc.name}>
          <CardHeader>
            <CardTitle>
              <h2 className="flex items-center gap-2">
                {doc.name}
                <Badge variant="outline">
                  {doc.examples.length} {doc.examples.length === 1 ? "example" : "examples"}
                </Badge>
              </h2>
            </CardTitle>
            <CardDescription>{doc.summary}</CardDescription>
            <p className="text-xs text-muted-foreground">Properties: {doc.properties}</p>
          </CardHeader>
          <CardContent>
            <Examples examples={doc.examples} />
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Together</h2>
          </CardTitle>
          <CardDescription>Components combined the way an agent builds a surface.</CardDescription>
        </CardHeader>
        <CardContent>
          <Examples examples={compositions} />
        </CardContent>
      </Card>
    </div>
  );
}
